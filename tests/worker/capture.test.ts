import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { CAPTURE_PATHS, MAX_PENDING_CAPTURES } from '../../src/shared/api/index.ts';
import { MAX_CAPTURE_TOKENS } from '../../worker/lib/capture-tokens.ts';
import { type CaptureWorker, DONE, refused, startCaptureWorker } from './capture-household.ts';

const SHOP = { merchant: 'Corner Shop', amount: '$12.50' };
const NO_ID = '00000000-0000-4000-8000-000000000000';
const today = () => new Date().toISOString().slice(0, 10);
/** Never on a whole minute, which doesn't count as an exact time. */
const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString().replace(/\d{2}\.\d{3}Z$/, '07.089Z');

let app: CaptureWorker;

beforeAll(async () => {
  app = await startCaptureWorker();
});
afterAll(async () => {
  await app?.stop();
});
beforeEach(async () => {
  await app.sql('DELETE FROM captures');
  await app.sql('DELETE FROM capture_tokens');
});

/** Captures of a token that wait, without sending them one by one. */
const fill = (tokenId: string, count: number) =>
  app.sql(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
     INSERT INTO captures (id, token_id, household_id, member_id, merchant, amount_cents, captured_at)
     SELECT 'filled-' || t.id || i, t.id, household_id, member_id, 'Shop', 100, '2030-01-01T00:00:00.000Z'
     FROM n, capture_tokens t WHERE t.id = ?1`,
    tokenId,
    count,
  );

describe('a token', () => {
  test('is made, used, listed and revoked', async () => {
    const { info, token } = await app.newToken('ana', ' My  phone ');
    expect(token).toMatch(/^bena_[0-9a-f]{64}$/);
    expect(info).toEqual({ id: info.id, label: 'My phone', createdOn: today() });
    expect(await app.tokens('ana')).toEqual([info]);

    expect(await app.post(token, SHOP)).toEqual(DONE);
    expect(await app.tokens('ana')).toEqual([{ ...info, lastUsedOn: today() }]);

    expect(await app.revoke('ana', info.id)).toEqual(DONE);
    expect(await app.tokens('ana')).toEqual([]);
    expect(await app.post(token, SHOP)).toMatchObject(refused(401, 'unauthenticated'));
    // What it sent before stays, and a repeated revoke is fine.
    expect(await app.inbox('ana')).toHaveLength(1);
    expect(await app.revoke('ana', info.id)).toEqual(DONE);
  });

  test('revoked while a post is under way adds nothing', async () => {
    const { token } = await app.newToken('ana');
    // Just after the post has found the token.
    await app.sql(
      'CREATE TRIGGER revoke_meanwhile AFTER UPDATE OF last_used_on ON capture_tokens BEGIN DELETE FROM capture_tokens; END',
    );
    try {
      expect(await app.post(token, SHOP)).toMatchObject(refused(401, 'unauthenticated'));
    } finally {
      await app.sql('DROP TRIGGER revoke_meanwhile');
    }
    expect(await app.inbox('ana')).toEqual([]);
  });

  test('is stored as its hash alone', async () => {
    const { token } = await app.newToken('ana');
    await app.post(token, SHOP);
    const stored = JSON.stringify([
      await app.sql('SELECT * FROM capture_tokens'),
      await app.sql('SELECT * FROM captures'),
    ]);
    expect(stored).toContain(createHash('sha256').update(token).digest('hex'));
    expect(stored).not.toContain(token.slice(5));
    expect(JSON.stringify(await app.tokens('ana'))).not.toContain(token.slice(5));
  });

  test('notes its last use once a day', async () => {
    const { token } = await app.newToken('ana');
    await app.sql("UPDATE capture_tokens SET last_used_on = '2026-01-01'");
    // It counts the writes of that column.
    await app.sql('CREATE TABLE use_writes (n INTEGER)');
    await app.sql(
      'CREATE TRIGGER count_uses UPDATE OF last_used_on ON capture_tokens BEGIN INSERT INTO use_writes VALUES (1); END',
    );
    for (let i = 0; i < 3; i++) await app.post(token, SHOP);
    expect(await app.sql('SELECT n FROM use_writes')).toHaveLength(1);
    expect(await app.tokens('ana')).toMatchObject([{ lastUsedOn: today() }]);
    await app.sql('DROP TRIGGER count_uses');
    await app.sql('DROP TABLE use_writes');
  });

  test('is one of at most a few, also when made at the same moment', async () => {
    for (let i = 0; i < MAX_CAPTURE_TOKENS - 2; i++) await app.newToken('ana', `Phone ${i}`);
    const create = () => app.as('ana', 'POST', CAPTURE_PATHS.tokens, { label: 'One more' });
    const made = await Promise.all(Array.from({ length: 6 }, create));
    expect(made.filter((a) => a.status === 200)).toHaveLength(2);
    expect(made.filter((a) => a.status !== 200)).toEqual(
      Array.from({ length: 4 }, () => refused(429, 'limit_reached')),
    );
    expect((await app.tokens('ana')).map((t) => t.label)).toEqual([
      'One more',
      'One more',
      ...Array.from({ length: MAX_CAPTURE_TOKENS - 2 }, (_, i) => `Phone ${i}`).reverse(),
    ]);
    // Each member has their own.
    await app.newToken('ben');
  });

  test('needs a label', async () => {
    for (const body of ['', '{}', '{"label":" "}', JSON.stringify({ label: 'x'.repeat(61) })])
      expect(await app.as('ana', 'POST', CAPTURE_PATHS.tokens, body)).toMatchObject(
        refused(400, 'invalid'),
      );
    expect(await app.tokens('ana')).toEqual([]);
  });
});

describe('a post from a phone', () => {
  test('waits in the inbox of the member who made the token', async () => {
    const { token } = await app.newToken('ana');
    const at = minutesAgo(5);
    const body = { merchant: 'Corner Shop', amount: 1234.56, card: 'Blue card', at };
    expect(await app.post(token, body)).toEqual(DONE);
    const [capture, ...others] = await app.inbox('ana');
    expect(others).toEqual([]);
    expect(capture).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/) as string,
      merchant: 'Corner Shop',
      amountCents: 123456,
      card: 'Blue card',
      capturedAt: at,
    });
    expect(await app.inbox('ana')).toEqual([capture]);
  });

  test('can be a notification as plain text', async () => {
    const { token } = await app.newToken('ana');
    expect(await app.post(token, 'Joe\'s "Best"\n$12.50 with Visa •• 1234')).toEqual(DONE);
    expect(await app.post(token, 'Corner Shop\n-$12.50. Balance: $900.00')).toMatchObject(
      refused(400, 'invalid'),
    );
    expect(await app.inbox('ana')).toMatchObject([
      { merchant: 'Joe\'s "Best"', amountCents: 1250, card: '•• 1234' },
    ]);
  });

  test('needs neither a card nor a time', async () => {
    const { token } = await app.newToken('ana');
    const before = Date.now();
    await app.post(token, SHOP);
    const [capture] = await app.inbox('ana');
    expect(capture).not.toHaveProperty('card');
    expect(Date.parse(capture?.capturedAt ?? '')).toBeGreaterThanOrEqual(before - 1000);
  });

  test('asks neither Google nor the household', async () => {
    const { token } = await app.newToken('ana');
    const asked = app.google.requests.length;
    await app.post(token, SHOP);
    await app.post('bena_unknown', SHOP);
    expect(app.google.requests).toHaveLength(asked);
  });

  test('without a good token is refused before its body is read', async () => {
    const { token } = await app.newToken('ana');
    const unknown = `bena_${'0'.repeat(64)}`;
    for (const bad of [
      undefined,
      '',
      'x',
      unknown,
      token.slice(5),
      `${token}0`,
      token.slice(0, -1),
    ])
      for (const body of [SHOP, 'not JSON'])
        expect(await app.post(bad, body), String(bad)).toMatchObject(
          refused(401, 'unauthenticated'),
        );
    // A member's own sign-in is no capture token, and a capture token is no sign-in.
    expect(await app.as('ana', 'POST', CAPTURE_PATHS.post, SHOP)).toMatchObject(
      refused(401, 'unauthenticated'),
    );
    for (const path of [CAPTURE_PATHS.inbox, CAPTURE_PATHS.tokens])
      expect(await app.call('GET', path, token)).toMatchObject(refused(401, 'unauthenticated'));
    expect(await app.inbox('ana')).toEqual([]);
  });

  test('that is malformed or too large is refused', async () => {
    const { token } = await app.newToken('ana');
    const bodies = [
      '',
      'not JSON',
      '[]',
      { merchant: 'Corner Shop' },
      { ...SHOP, amount: 0 },
      { ...SHOP, at: 'yesterday' },
      { ...SHOP, note: 'x'.repeat(9000) },
      new Uint8Array(1_000_000),
      new Uint8Array([0xff, 0xfe, 0x00]),
    ];
    for (const body of bodies)
      expect(await app.post(token, body)).toMatchObject(refused(400, 'invalid'));
    expect(await app.inbox('ana')).toEqual([]);
  });

  // An answer sent over a body that is still arriving was lost, most of the time at this size.
  test('and is large, gets its refusal every time', async () => {
    const { token } = await app.newToken('ana');
    const large = new Uint8Array(5_000_000);
    for (let i = 0; i < 5; i++) {
      expect(await app.post(token, large)).toMatchObject(refused(400, 'invalid'));
      expect(await app.post('bena_unknown', large)).toMatchObject(refused(401, 'unauthenticated'));
    }
    expect(await app.inbox('ana')).toEqual([]);
  });

  test('with half of a character is stored all the same', async () => {
    const { token } = await app.newToken('ana');
    expect(await app.post(token, '{"merchant":"Shop \\ud83d","amount":1}')).toEqual(DONE);
    expect(await app.inbox('ana')).toMatchObject([{ amountCents: 100 }]);
  });
});

describe('the same purchase twice', () => {
  const at = minutesAgo(30);

  test('sent again with the same exact time, is one', async () => {
    const { token } = await app.newToken('ana');
    for (const card of [{}, { card: 'Blue card' }]) {
      const body = { ...SHOP, ...card, at };
      const answers = await Promise.all([1, 2, 3].map(() => app.post(token, body)));
      expect(answers).toEqual([DONE, DONE, DONE]);
    }
    expect(await app.inbox('ana')).toHaveLength(2);
  });

  test('stays one after it was handled', async () => {
    const { token } = await app.newToken('ana');
    await app.post(token, { ...SHOP, at });
    const [capture] = await app.inbox('ana');
    await app.resolve('ana', capture?.id ?? '');
    expect(await app.post(token, { ...SHOP, at })).toEqual(DONE);
    expect(await app.inbox('ana')).toEqual([]);
  });

  test('is two when anything differs, or no exact time says it is the same', async () => {
    const { token } = await app.newToken('ana');
    const toTheMinute = at.replace(/:\d{2}\.\d{3}Z$/, 'Z');
    const withZeros = toTheMinute.replace('Z', ':00Z');
    const different = [
      { ...SHOP, at },
      { ...SHOP, at: minutesAgo(29) },
      { ...SHOP, at, amount: 12.51 },
      { ...SHOP, at, merchant: 'Corner Shop 2' },
      { ...SHOP, at, card: 'Blue card' },
      SHOP,
      SHOP,
      { ...SHOP, at: toTheMinute },
      { ...SHOP, at: toTheMinute },
      { ...SHOP, at: withZeros },
      { ...SHOP, at: withZeros },
    ];
    for (const body of different) expect(await app.post(token, body)).toEqual(DONE);
    expect(await app.inbox('ana')).toHaveLength(different.length);
    // And when two phones send it.
    await app.post((await app.newToken('ana')).token, { ...SHOP, at });
    expect(await app.inbox('ana')).toHaveLength(different.length + 1);
  });
});

describe('the limit of waiting captures', () => {
  test('holds when posts arrive together, and counts for each token', async () => {
    const { info, token } = await app.newToken('ana');
    await fill(info.id, MAX_PENDING_CAPTURES - 3);
    const answers = await Promise.all(Array.from({ length: 12 }, () => app.post(token, SHOP)));
    expect(answers.filter((a) => a.status === 204)).toHaveLength(3);
    expect(answers.filter((a) => a.status !== 204)).toEqual(
      Array.from({ length: 9 }, () => refused(429, 'limit_reached')),
    );
    expect(await app.inbox('ana')).toHaveLength(MAX_PENDING_CAPTURES);

    expect(await app.post((await app.newToken('ana')).token, SHOP)).toEqual(DONE);
    const all = await app.inbox('ana');
    expect(all).toHaveLength(MAX_PENDING_CAPTURES + 1);

    const own = all.find((c) => c.id.startsWith('filled-'));
    await app.sql(
      "UPDATE captures SET handled_at = '2030-01-01T00:00:00.000Z', outcome = 'dismissed' WHERE id = ?",
      own?.id,
    );
    expect(await app.post(token, SHOP)).toEqual(DONE);
    expect(await app.post(token, SHOP)).toMatchObject(refused(429, 'limit_reached'));
  });

  test('a repeat of the last one that fitted is answered as the first was', async () => {
    const { info, token } = await app.newToken('ana');
    await fill(info.id, MAX_PENDING_CAPTURES - 1);
    const body = { ...SHOP, at: minutesAgo(1) };
    expect(await app.post(token, body)).toEqual(DONE);
    expect(await app.post(token, body)).toEqual(DONE);
    expect(await app.post(token, { ...body, amount: 1 })).toMatchObject(
      refused(429, 'limit_reached'),
    );
  });
});

describe('the inbox', () => {
  test('is newest first, by when it was bought', async () => {
    const { token } = await app.newToken('ana');
    for (const [merchant, at] of [
      ['second', minutesAgo(20)],
      ['third', minutesAgo(30)],
      ['first', minutesAgo(10)],
    ])
      await app.post(token, { merchant, amount: 1, at });
    expect((await app.inbox('ana')).map((c) => c.merchant)).toEqual(['first', 'second', 'third']);
  });

  test('lets go of what was confirmed or dismissed, and a repeat is fine', async () => {
    const { token } = await app.newToken('ana');
    await app.post(token, { merchant: 'Bakery', amount: 1 });
    await app.post(token, { merchant: 'Cinema', amount: 2 });
    await app.post(token, { merchant: 'Garage', amount: 3 });
    const captures = await app.inbox('ana');
    const id = (merchant: string) => captures.find((c) => c.merchant === merchant)?.id ?? '';
    expect(await app.resolve('ana', id('Bakery'), 'confirmed')).toEqual(DONE);
    expect(await app.resolve('ana', id('Cinema'), 'dismissed')).toEqual(DONE);
    expect((await app.inbox('ana')).map((c) => c.merchant)).toEqual(['Garage']);

    const handled = () =>
      app.sql(
        'SELECT merchant, outcome, handled_at FROM captures WHERE handled_at IS NOT NULL ORDER BY merchant',
      );
    const before = await handled();
    expect(before).toMatchObject([
      { merchant: 'Bakery', outcome: 'confirmed' },
      { merchant: 'Cinema', outcome: 'dismissed' },
    ]);
    expect(await app.resolve('ana', id('Bakery'), 'confirmed')).toEqual(DONE);
    expect(await app.resolve('ana', id('Cinema'), 'confirmed')).toEqual(DONE);
    expect(await handled()).toEqual(before);
  });

  test('refuses an unknown outcome or capture', async () => {
    const { token } = await app.newToken('ana');
    await app.post(token, SHOP);
    const [capture] = await app.inbox('ana');
    const path = `${CAPTURE_PATHS.inbox}/${capture?.id}`;
    for (const query of ['', '?outcome=', '?outcome=deleted'])
      expect(await app.as('ana', 'DELETE', path + query)).toMatchObject(refused(400, 'invalid'));
    expect(await app.resolve('ana', NO_ID)).toMatchObject(refused(404, 'not_found'));
    expect(await app.inbox('ana')).toEqual([capture]);
  });
});

// `cleo` has Ana's member id in another household, so each test also fails if a query forgets the household.
describe.each(['ben', 'cleo'] as const)('another member (%s)', (other) => {
  test('neither sees nor handles captures or tokens that are not theirs', async () => {
    const { info, token } = await app.newToken('ana');
    await app.post(token, SHOP);
    const [capture] = await app.inbox('ana');
    expect(await app.inbox(other)).toEqual([]);
    expect(await app.tokens(other)).toEqual([]);
    expect(await app.resolve(other, capture?.id ?? '')).toMatchObject(refused(404, 'not_found'));
    await app.revoke(other, info.id);
    expect(await app.inbox('ana')).toEqual([capture]);
    expect(await app.tokens('ana')).toMatchObject([{ id: info.id }]);
    expect(await app.post(token, SHOP)).toEqual(DONE);
  });
});

test('only members reach the inbox and the tokens', async () => {
  const calls = [
    ['GET', CAPTURE_PATHS.inbox],
    ['DELETE', `${CAPTURE_PATHS.inbox}/${NO_ID}?outcome=confirmed`],
    ['GET', CAPTURE_PATHS.tokens],
    ['POST', CAPTURE_PATHS.tokens],
    ['DELETE', `${CAPTURE_PATHS.tokens}/${NO_ID}`],
  ] as const;
  for (const [method, path] of calls) {
    expect(await app.call(method, path), path).toMatchObject(refused(401, 'unauthenticated'));
    expect(await app.as('dora', method, path), path).toMatchObject(refused(403, 'forbidden'));
  }
});

test('any other method or address is not found', async () => {
  const { token } = await app.newToken('ana');
  const calls = [
    ['GET', CAPTURE_PATHS.post],
    ['PUT', CAPTURE_PATHS.post],
    ['POST', `${CAPTURE_PATHS.post}/`],
    ['POST', `${CAPTURE_PATHS.post}/${NO_ID}`],
    ['POST', CAPTURE_PATHS.inbox],
    ['DELETE', CAPTURE_PATHS.inbox],
    ['GET', `${CAPTURE_PATHS.inbox}/${NO_ID}`],
    ['DELETE', `${CAPTURE_PATHS.inbox}/not-an-id?outcome=confirmed`],
    ['DELETE', `${CAPTURE_PATHS.inbox}/%3Cid%3E?outcome=confirmed`],
    ['DELETE', `${CAPTURE_PATHS.inbox}/x/${NO_ID}?outcome=confirmed`],
    ['DELETE', `${CAPTURE_PATHS.tokens}/%F0%28`],
    ['PATCH', `${CAPTURE_PATHS.tokens}/${NO_ID}`],
  ] as const;
  for (const [method, path] of calls) {
    expect(await app.as('ana', method, path), `${method} ${path}`).toMatchObject(
      refused(404, 'not_found'),
    );
    expect(await app.call(method, path, token)).toMatchObject(refused(404, 'not_found'));
  }
});

// The last one: it breaks the database.
test('a failing database is a 503, and nothing private is in the log or in any refusal', async () => {
  const { token } = await app.newToken('ana', 'Made-up label');
  const body = {
    merchant: 'Made-up Merchant',
    amount: 9876.54,
    card: 'Made-up card',
    at: minutesAgo(3),
  };
  await app.post(token, { ...body, amount: 'Made-up amount' });
  await app.sql('DROP TABLE captures');
  expect(await app.post(token, body)).toMatchObject(refused(503, 'unavailable'));
  expect((await app.as('ana', 'GET', CAPTURE_PATHS.inbox)).status).toBe(503);
  const logged = app.worker.logs();
  expect(logged).toContain('no such table');
  const refusals = app.answers.filter((text) => text.startsWith('{"error"'));
  expect(refusals.length).toBeGreaterThan(50);
  for (const secret of [
    ...app.secrets,
    'Made-up',
    'Corner Shop',
    '9876',
    '987654',
    '@example.com',
  ]) {
    expect(logged).not.toContain(secret);
    expect(refusals.join()).not.toContain(secret);
  }
});
