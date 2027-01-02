import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { CALENDAR_PATHS, type NewCalendarSubscription } from '../../src/shared/api/index.ts';
import {
  addHousehold,
  CASEY,
  days,
  JAMIE,
  MONDAY,
  ROBIN,
  type Setup,
  startSetup,
} from './calendar-household.ts';

const SUBSCRIPTION = CALENDAR_PATHS.subscription;
/** A Tuesday, so that the weekly message has no part in it. */
const TODAY = days(MONDAY, 1);

let setup: Setup;
/** Every token that was handed out, to look for them in the log. */
const tokens: string[] = [];

beforeAll(async () => {
  setup = await startSetup();
});
beforeEach(() => setup.reset());
afterAll(async () => {
  await setup?.worker.stop();
});

/** Makes an address and returns its path. */
async function subscribe(email: string): Promise<string> {
  const response = await setup.as(email, 'POST', SUBSCRIPTION);
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as NewCalendarSubscription;
  const { origin, pathname } = new URL(url);
  expect(origin).toBe('http://app.example.com');
  const token = /^\/api\/calendar\/([\w-]{43})\.ics$/.exec(pathname)?.[1];
  tokens.push(token ?? 'no token');
  expect(token).toBeDefined();
  return pathname;
}

const read = async (path: string, init?: RequestInit) => {
  const response = await setup.worker.fetch(path, init);
  return {
    status: response.status,
    headers: response.headers,
    etag: response.headers.get('etag') ?? '',
    text: await response.text(),
  };
};
/** The text with its folded lines joined. */
const unfolded = (text: string) => text.replaceAll('\r\n ', '');
const build = (at = TODAY) => setup.worker.scheduled(at);
const setCalendar = (memberId: string, calendar: Record<string, boolean>, household = 'home') =>
  setup.google.documents.set(`households/${household}/preferences/${memberId}`, {
    calendar: {
      includeResets: true,
      includeVouchers: true,
      includeRenewals: false,
      includeSignupDeadlines: false,
      ...calendar,
    },
  });

describe('the address', () => {
  const status = async (email: string) => (await setup.as(email, 'GET', SUBSCRIPTION)).json();

  test('is made, replaced and revoked by its member', async () => {
    expect(await status(ROBIN)).toEqual({ active: false });
    const first = await subscribe(ROBIN);
    const createdOn: unknown = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);
    expect(await status(ROBIN)).toEqual({ active: true, createdOn });
    expect(await status(JAMIE)).toEqual({ active: false });
    await build();
    const { text } = await read(first);

    const second = await subscribe(ROBIN);
    expect((await read(first)).status).toBe(404);
    // With the dates it had, without waiting for a run.
    expect((await read(second)).text).toBe(text);

    const revoked = await setup.as(ROBIN, 'DELETE', SUBSCRIPTION);
    expect(revoked.status).toBe(204);
    expect((await read(second)).status).toBe(404);
    expect(await status(ROBIN)).toEqual({ active: false });
    expect(await setup.sql('SELECT * FROM calendar_feeds')).toEqual([]);
  });

  test("one member's address has nothing to do with another's", async () => {
    const robins = await subscribe(ROBIN);
    const jamies = await subscribe(JAMIE);
    await setup.as(JAMIE, 'DELETE', SUBSCRIPTION);
    expect((await read(robins)).status).toBe(200);
    expect((await read(jamies)).status).toBe(404);
  });

  test('is stored as a hash alone', async () => {
    const path = await subscribe(ROBIN);
    const token = tokens.at(-1) ?? '';
    const stored = JSON.stringify(await setup.sql('SELECT * FROM calendar_feeds'));
    expect(stored).toContain('robin');
    expect(stored).not.toContain(token);
    expect((await read(path)).status).toBe(200);
  });

  test.each(['GET', 'POST', 'DELETE'])('%s needs a sign-in', async (method) => {
    expect((await setup.worker.fetch(SUBSCRIPTION, { method })).status).toBe(401);
    expect((await setup.as('stranger@example.com', method, SUBSCRIPTION)).status).toBe(403);
  });

  test('has no other methods and nothing below it', async () => {
    expect((await setup.as(ROBIN, 'PUT', SUBSCRIPTION)).status).toBe(404);
    expect((await setup.as(ROBIN, 'GET', `${SUBSCRIPTION}/x`)).status).toBe(404);
  });
});

describe('the feed', () => {
  test('before the first run is a whole calendar without events', async () => {
    const path = await subscribe(ROBIN);
    const { status, headers, text } = await read(path);
    expect(status).toBe(200);
    expect(headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(headers.get('cache-control')).toBe('private, no-cache');
    expect(headers.has('etag')).toBe(false);
    expect(text).toMatch(/^BEGIN:VCALENDAR\r\n[^]*BEGIN:VTIMEZONE[^]*END:VCALENDAR\r\n$/);
    expect(text).not.toContain('BEGIN:VEVENT');
  });

  test('comes from the database alone', async () => {
    const path = await subscribe(ROBIN);
    await build();
    setup.google.requests.length = 0;
    const { text } = await read(path);
    expect(unfolded(text)).toContain('SUMMARY:EXAMPLE 1: Dining credit resets\r\n');
    expect(text).toContain('DTSTART;VALUE=DATE:20300401\r\n');
    expect(setup.google.requests).toEqual([]);
  });

  test('an unchanged feed is not sent again', async () => {
    const path = await subscribe(ROBIN);
    await build();
    const { etag } = await read(path);
    expect(etag).toMatch(/^"[\w-]{43}"$/);
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const again = await read(path, { headers: { 'if-none-match': header } });
      expect(again).toMatchObject({ status: 304, text: '', etag });
      expect(again.headers.get('cache-control')).toBe('private, no-cache');
    }
    const other = await read(path, { headers: { 'if-none-match': '"other"' } });
    expect(other.status).toBe(200);
  });

  test('HEAD gives the same headers and no text', async () => {
    const path = await subscribe(ROBIN);
    await build();
    const { etag } = await read(path);
    const head = await read(path, { method: 'HEAD' });
    expect(head).toMatchObject({ status: 200, text: '', etag });
    expect(head.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
  });

  test('every address without a feed gets the same answer', async () => {
    const live = await subscribe(ROBIN);
    const revoked = await subscribe(JAMIE);
    await setup.as(JAMIE, 'DELETE', SUBSCRIPTION);
    const answers = [
      await read(revoked),
      await read(CALENDAR_PATHS.feed('A'.repeat(43))),
      await read(CALENDAR_PATHS.feed('short')),
      await read(CALENDAR_PATHS.feed(`${'A'.repeat(42)}%2F`)),
      await read(`${live}/more`),
      await read('/api/calendar/'),
      await read(live, { method: 'POST' }),
    ];
    for (const { status, text } of answers) expect([status, text]).toEqual([404, answers[0]?.text]);
  });
});

describe('the daily run', () => {
  test('reads nothing when nobody has an address', async () => {
    await build();
    expect(setup.google.requests).toEqual([]);
  });

  test("each feed follows its member's own choices", async () => {
    const robins = await subscribe(ROBIN);
    const jamies = await subscribe(JAMIE);
    setCalendar('jamie', { includeRenewals: true });
    await build();
    expect((await read(robins)).text).not.toContain('renews');
    expect((await read(jamies)).text).toContain('SUMMARY:EXAMPLE 1 renews\r\n');

    setCalendar('jamie', { includeResets: false });
    await build(days(TODAY, 1));
    expect((await read(jamies)).text).not.toContain('BEGIN:VEVENT');
    expect((await read(robins)).text).toContain('BEGIN:VEVENT');
  });

  test('writes only what changed', async () => {
    const path = await subscribe(ROBIN);
    await build();
    const first = await read(path);
    await build(days(TODAY, 1));
    // The same text to the byte, so with the time of the first build in it.
    expect(await read(path)).toMatchObject({ etag: first.etag, text: first.text });
    await build(days(TODAY, 60));
    const later = await read(path);
    expect(later.etag).not.toBe(first.etag);
    expect(later.text).toContain('DTSTART;VALUE=DATE:20300601\r\n');
  });

  test("uses the household's own day", async () => {
    // 09:00 UTC on 1 April is still 31 March in Honolulu, and the reset is still ahead.
    const path = await subscribe(ROBIN);
    const settings = setup.google.documents.get('households/home');
    setup.google.documents.set('households/home', { ...settings, timezone: 'Pacific/Honolulu' });
    await build(new Date('2030-04-01T09:00:00Z'));
    const starts = (await read(path)).text.match(/DTSTART;VALUE=DATE:\d+/g);
    expect(starts).toEqual(['DTSTART;VALUE=DATE:20300401']);
  });

  test('a household that fails keeps its feed and does not stop the other', async () => {
    addHousehold(setup.google, 'away', { [CASEY]: 'casey' });
    const caseys = await subscribe(CASEY);
    const robins = await subscribe(ROBIN);
    await build();
    const before = await read(caseys);
    expect(before.text).toContain('BEGIN:VEVENT');

    const settings = setup.google.documents.get('households/away');
    setup.google.documents.set('households/away', { ...settings, timezone: 'Nowhere/Made-up' });
    await expect(build(days(TODAY, 60))).rejects.toThrow();
    expect(await read(caseys)).toMatchObject({ etag: before.etag, text: before.text });
    expect((await read(robins)).text).toContain('DTSTART;VALUE=DATE:20300601\r\n');
    expect(setup.worker.logs()).toContain('calendar-build failed');
    expect(setup.worker.logs()).not.toContain('Made-up');
  });

  test('a day that does not exist leaves the feed as it was, and is not in the log', async () => {
    const path = await subscribe(ROBIN);
    // Comes after Robin's, and doesn't hold the day.
    const jamies = await subscribe(JAMIE);
    setCalendar('jamie', { includeVouchers: false });
    await build();
    const before = await read(path);
    setup.google.documents.set('households/home/vouchers/voucher-1', {
      kind: 'free_night',
      program: 'Example Hotels',
      issuedOn: '2030-01-01',
      expiresOn: '2031-02-30',
      redeemed: false,
    });
    await expect(build(days(TODAY, 60))).rejects.toThrow();
    expect(await read(path)).toMatchObject({ etag: before.etag, text: before.text });
    expect((await read(jamies)).text).toContain('DTSTART;VALUE=DATE:20300601\r\n');
    expect(setup.worker.logs()).not.toContain('2031-02-30');
  });

  test('a failure to read the household leaves every feed as it was', async () => {
    const path = await subscribe(ROBIN);
    await build();
    const before = await read(path);
    setup.google.firestoreStatus = 500;
    await expect(build(days(TODAY, 60))).rejects.toThrow();
    expect(await read(path)).toMatchObject({ status: 200, etag: before.etag, text: before.text });
  });
});

describe('a person who left the household', () => {
  const stopped = () =>
    setup.sql('SELECT member_id, etag, body FROM calendar_feeds WHERE stopped_at IS NOT NULL');

  test('has no feed after the next run, and the others keep theirs', async () => {
    const robins = await subscribe(ROBIN);
    const jamies = await subscribe(JAMIE);
    await build();
    // The household's list of members still has them.
    setup.google.documents.delete(`allowlist/${JAMIE}`);
    await build(days(TODAY, 1));
    expect(await read(jamies)).toMatchObject({ status: 503, etag: '' });
    expect((await read(robins)).status).toBe(200);
    expect(await stopped()).toEqual([{ member_id: 'jamie', etag: null, body: null }]);

    // The address itself goes 30 days after that run.
    await build(days(TODAY, 31));
    expect((await read(jamies)).status).toBe(503);
    await build(days(TODAY, 32));
    expect((await read(jamies)).status).toBe(404);
    expect(await setup.sql('SELECT member_id FROM calendar_feeds')).toEqual([
      { member_id: 'robin' },
    ]);
  });

  test('has the same feed again once a mistake in the allowlist is put right', async () => {
    const robins = await subscribe(ROBIN);
    await build();
    const before = await read(robins);
    const entry = `allowlist/${ROBIN}`;
    setup.google.documents.set(entry, { householdId: 'home', memberID: 'robin' });
    await build(days(TODAY, 1));
    await build(days(TODAY, 2));
    expect((await read(robins)).status).toBe(503);

    setup.google.documents.set(entry, { householdId: 'home', memberId: 'robin' });
    const home = setup.google.documents.get('households/home');
    setup.google.documents.set('households/home', { ...home, timezone: 'Nowhere/Made-up' });
    await expect(build(days(TODAY, 3))).rejects.toThrow();
    // Back on the list, but without a text yet: not an empty calendar, which would clear the app's dates.
    expect((await read(robins)).status).toBe(503);
    setup.google.documents.set('households/home', home ?? {});
    // The same day as the first build, since the events in a feed move on with the day.
    await build();
    expect(await read(robins)).toMatchObject({ status: 200, etag: before.etag });
  });

  test('an empty allowlist stops every feed and deletes none', async () => {
    await subscribe(ROBIN);
    await subscribe(JAMIE);
    await build();
    for (const email of [ROBIN, JAMIE]) setup.google.documents.delete(`allowlist/${email}`);
    await build(days(TODAY, 1));
    expect(await stopped()).toHaveLength(2);
  });

  test('a list that can not be read stops nothing', async () => {
    const path = await subscribe(ROBIN);
    await build();
    setup.google.documents.delete(`allowlist/${ROBIN}`);
    setup.google.firestoreStatus = 500;
    await expect(build(days(TODAY, 1))).rejects.toThrow();
    expect((await read(path)).status).toBe(200);
    expect(await stopped()).toEqual([]);
  });

  test('a member of another household with the same id does not count', async () => {
    const path = await subscribe(JAMIE);
    await build();
    setup.google.documents.delete(`allowlist/${JAMIE}`);
    addHousehold(setup.google, 'away', { [CASEY]: 'jamie' });
    await build(days(TODAY, 1));
    expect((await read(path)).status).toBe(503);
  });

  test('a new address works at once when they are back', async () => {
    const entry = `allowlist/${ROBIN}`;
    await subscribe(ROBIN);
    setup.google.documents.delete(entry);
    await build();
    setup.google.documents.set(entry, { householdId: 'home', memberId: 'robin' });
    expect((await read(await subscribe(ROBIN))).status).toBe(200);
  });

  test('has none even when reading the household fails', async () => {
    const jamies = await subscribe(JAMIE);
    setup.google.documents.delete(`allowlist/${JAMIE}`);
    setup.google.documents.set('households/home', { timezone: 'Nowhere/Made-up' });
    await subscribe(ROBIN);
    await expect(build()).rejects.toThrow();
    expect((await read(jamies)).status).toBe(503);
  });

  test('a feed stops when no run has confirmed its member for over a week', async () => {
    const path = await subscribe(ROBIN);
    await build(days(new Date(), -6));
    expect((await read(path)).status).toBe(200);
    await build(days(new Date(), -8));
    // Not a 404: the next good run brings it back.
    expect((await read(path)).status).toBe(503);
    await build(new Date());
    expect((await read(path)).status).toBe(200);
  });
});

test('no token was logged', () => {
  expect(tokens.length).toBeGreaterThan(10);
  for (const token of tokens) expect(setup.worker.logs()).not.toContain(token);
});
