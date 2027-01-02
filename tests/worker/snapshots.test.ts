import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { SNAPSHOT_PATHS, type SnapshotInfo, SNAPSHOTS_KEPT } from '../../src/shared/api/index.ts';
import type { HouseholdBackup, HouseholdData } from '../../src/shared/domain/index.ts';
import { addDays } from '../../src/shared/periods/dates.ts';
import { snapshotWeek } from '../../worker/jobs/snapshot.ts';
import { isWeeklyDay } from '../../worker/lib/weekly.ts';
import { type FakeGoogle, fakeGoogle } from './google.ts';
import { startTestWorker, type TestWorker } from './harness.ts';

let google: FakeGoogle;
let worker: TestWorker;

const ANA = 'ana@example.com';
const EVE = 'eve@example.com';
const STRANGER = 'stranger@example.com';
/** In everything that is private here, to look for in the log and in error answers. */
const PRIVATE = 'zebra';
/** The snapshot day, in most of the world. */
const THURSDAY = '2030-01-03';
const at = (day: string) => new Date(`${day}T09:00:00Z`);

beforeAll(async () => {
  google = await fakeGoogle();
  const main = 'tests/worker/snapshot-entry.ts';
  worker = await startTestWorker({ main, vars: google.vars, outbound: google.outbound });
});

afterAll(async () => {
  await worker?.stop();
});

beforeEach(async () => {
  google.firestoreStatus = 200;
  google.breakOff = false;
  google.documents.clear();
  put(`allowlist/${ANA}`, { householdId: 'home', memberId: 'ana' });
  await sql('DELETE FROM snapshots');
});

const put = (path: string, data: Record<string, unknown>) => google.documents.set(path, data);

/** A household with one document of every kind, and one person's own search beside it. */
function furnish(id: string, settings: Record<string, unknown> = {}) {
  const home = `households/${id}`;
  put(home, {
    name: `The ${PRIVATE} home`,
    timezone: 'America/New_York',
    feeWaived: false,
    ...settings,
  });
  put(`${home}/members/ana`, { name: 'Ana', order: 1 });
  put(`${home}/cards/card-1`, {
    templateId: 'example/card',
    label: 'EXAMPLE 1',
    notes: `Zoë’s ${PRIVATE} 漢字 🎫`,
  });
  put(`${home}/ledger/event-1`, { type: 'claim', cardInstanceId: 'card-1', amountCents: 1234 });
  put(`${home}/vouchers/v1`, { kind: 'free_night', redeemed: false });
  put(`${home}/offers/o1`, { merchant: `${PRIVATE} shop`, rewardCents: 500 });
  put(`${home}/diningSpots/d1`, { name: `${PRIVATE} diner` });
  put(`${home}/enrollments/e1`, { memberId: 'ana', state: 'enrolled' });
  put(`${home}/preferences/ana`, { themeId: 'example' });
  put(`${home}/aliases/all`, {
    member: { 'corner shop': { categoryIds: ['groceries'], lastUsedOn: '2030-01-02' } },
  });
  put('users/made-up-uid/diningHistory/s1', { wish: 'a secret dinner' });
}

async function sql<T = Record<string, unknown>>(text: string, ...values: unknown[]): Promise<T[]> {
  const body = JSON.stringify({ sql: text, values });
  const response = await worker.fetch('/api/test/sql', { method: 'POST', body });
  if (!response.ok) throw new Error(`${text}: ${await response.text()}`);
  return (await response.json()) as T[];
}

const count = async (table: string) =>
  (await sql<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))[0]?.n;

async function get(path: string, email: string | null = ANA, method = 'GET') {
  const headers: Record<string, string> = email
    ? { authorization: `Bearer ${await google.idToken(email)}` }
    : {};
  const response = await worker.fetch(path, { method, headers });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

const list = async (email = ANA): Promise<SnapshotInfo[]> => {
  const { status, text } = await get(SNAPSHOT_PATHS.list, email);
  expect(status).toBe(200);
  return JSON.parse(text) as SnapshotInfo[];
};

/** The one snapshot there is. */
async function only(): Promise<SnapshotInfo> {
  const [info, ...others] = await list();
  if (!info || others.length > 0) throw new Error('Expected one snapshot');
  return info;
}

const weeks = async () =>
  (await sql<{ week: string }>('SELECT week FROM snapshots ORDER BY week')).map((r) => r.week);

async function expectRefused(
  answer: { status: number; text: string },
  status: number,
  code: string,
) {
  expect(answer.status).toBe(status);
  expect(JSON.parse(answer.text)).toEqual({ error: { code, message: expect.any(String) } });
  expect(answer.text).not.toContain(PRIVATE);
}

/** Snapshots of the weeks before the first one, `old-1` being the newest. */
async function addOlder(howMany: number) {
  for (let n = 1; n <= howMany; n++) {
    const day = addDays(THURSDAY, -7 * n);
    await sql(
      `INSERT INTO snapshots (id, household_id, week, taken_at, bytes) VALUES (?, 'home', ?, ?, 1)`,
      `old-${n}`,
      day,
      at(day).toISOString(),
    );
  }
}

describe('a weekly snapshot', () => {
  test('is the household as it was read, and a member gets it back as it was', async () => {
    furnish('home');
    const response = await worker.fetch('/api/test/household', { method: 'POST', body: '"home"' });
    const data = (await response.json()) as HouseholdData;
    google.requests = [];
    await worker.scheduled(at(THURSDAY));

    const info = await only();
    expect(info).toEqual({
      id: expect.any(String),
      takenAt: '2030-01-03T09:00:00.000Z',
      bytes: expect.any(Number),
    });
    const { status, headers, text } = await get(SNAPSHOT_PATHS.one(info.id));
    expect(status).toBe(200);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('cache-control')).toBe('no-store');
    expect(Buffer.byteLength(text)).toBe(info.bytes);
    const expected: HouseholdBackup = {
      schemaVersion: 1,
      exportedAt: '2030-01-03T09:00:00.000Z',
      data,
    };
    expect(JSON.parse(text)).toEqual(expected);
    for (const items of Object.values(data)) expect(items).not.toEqual([]);
  });

  test('has nothing of one person alone, and no address', async () => {
    furnish('home');
    google.requests = [];
    await worker.scheduled(at(THURSDAY));
    expect(google.requests.length).toBeGreaterThan(0);
    for (const url of google.requests) expect(url).not.toMatch(/users|diningHistory/);
    const { text } = await get(SNAPSHOT_PATHS.one((await only()).id));
    expect(text).not.toContain('a secret dinner');
    expect(text).not.toContain('@');
  });

  test('larger than one part comes back whole', async () => {
    furnish('home');
    // Random, so it hardly gets smaller.
    for (let n = 0; n < 30; n++)
      put(`households/home/vouchers/big-${n}`, {
        description: randomBytes(50_000).toString('base64'),
      });
    await worker.scheduled(at(THURSDAY));
    const parts = await sql<{ size: number }>('SELECT length(content) AS size FROM snapshot_parts');
    expect(parts).toHaveLength(2);
    for (const { size } of parts) expect(size).toBeLessThan(1_500_000);
    const { status, text } = await get(SNAPSHOT_PATHS.one((await only()).id));
    expect(status).toBe(200);
    const { data } = JSON.parse(text) as HouseholdBackup;
    expect(data.vouchers).toHaveLength(31);
    for (const { id, ...voucher } of data.vouchers)
      expect(voucher).toEqual(google.documents.get(`households/home/vouchers/${id}`));
  });
});

describe('the day', () => {
  test('is the household’s own, and no other day takes one', async () => {
    furnish('home', { timezone: 'Pacific/Pago_Pago' });
    for (const day of ['2030-01-01', '2030-01-02', THURSDAY]) await worker.scheduled(at(day));
    // Still Wednesday evening there.
    expect(await weeks()).toEqual([]);
    await worker.scheduled(at('2030-01-04'));
    expect(await weeks()).toEqual([THURSDAY]);
  });

  test('a lost run is made up for the day after, and not later', async () => {
    furnish('home');
    await worker.scheduled(at('2030-01-05'));
    expect(await weeks()).toEqual([]);
    await worker.scheduled(at('2030-01-04'));
    expect(await weeks()).toEqual([THURSDAY]);
  });

  test('never falls in a run that sends the weekly message, and every week has one', () => {
    const zones = ['Pacific/Pago_Pago', 'America/Adak', 'Europe/Lisbon', 'Pacific/Kiritimati'];
    const runs = Array.from({ length: 730 }, (_, n) => at(addDays('2029-01-01', n)));
    for (const run of runs) {
      const snapshot = zones.some((zone) => snapshotWeek(run, zone));
      const digest = zones.some((zone) => isWeeklyDay('digest', run, zone));
      expect(snapshot && digest, run.toISOString()).toBe(false);
    }
    for (const zone of zones) {
      const due = runs.map((run) => snapshotWeek(run, zone)).filter((week) => week !== null);
      const each = [...new Set(due)];
      // Each twice: on the day and on the next.
      expect(Math.abs(due.length - each.length * 2), zone).toBeLessThan(2);
      for (const [n, week] of each.slice(1).entries()) expect(week).toBe(addDays(each[n] ?? '', 7));
    }
  });
});

describe('repeated and lost runs', () => {
  test('the same week again changes nothing', async () => {
    furnish('home');
    await worker.scheduled(at(THURSDAY));
    const first = await list();
    await worker.scheduled(at(THURSDAY));
    await worker.scheduled(at('2030-01-04'));
    expect(await list()).toEqual(first);
    expect(await count('snapshot_parts')).toBe(1);
  });

  test('the latest eight weeks are kept, whatever was repeated', async () => {
    furnish('home');
    const thursdays = Array.from({ length: SNAPSHOTS_KEPT + 2 }, (_, n) =>
      addDays(THURSDAY, 7 * n),
    );
    for (const day of thursdays) {
      await worker.scheduled(at(day));
      await worker.scheduled(at(day));
      await worker.scheduled(at(addDays(day, 1)));
    }
    const kept = thursdays.slice(-SNAPSHOTS_KEPT);
    expect(await weeks()).toEqual(kept);
    expect((await list()).map((s) => s.takenAt.slice(0, 10))).toEqual(kept.toReversed());
    expect(await count('snapshot_parts')).toBe(SNAPSHOTS_KEPT);
  });

  test('a run cut off between parts leaves nothing, and the old ones stay', async () => {
    furnish('home');
    await worker.scheduled(at(THURSDAY));
    // All eight are there, so the next one will push one out, but only once it is stored.
    await addOlder(SNAPSHOTS_KEPT - 1);
    const before = await list();
    expect(before).toHaveLength(SNAPSHOTS_KEPT);
    for (let n = 0; n < 30; n++)
      put(`households/home/vouchers/big-${n}`, {
        description: randomBytes(50_000).toString('base64'),
      });
    await sql(
      `CREATE TRIGGER cut BEFORE INSERT ON snapshot_parts WHEN NEW.position = 1
       BEGIN SELECT RAISE(ABORT, 'cut off'); END`,
    );
    try {
      await expect(worker.scheduled(at('2030-01-10'))).rejects.toThrow('The cron ended');
    } finally {
      await sql('DROP TRIGGER cut');
    }
    expect(await list()).toEqual(before);
    expect(await count('snapshots')).toBe(SNAPSHOTS_KEPT);
    expect(await count('snapshot_parts')).toBe(1);

    await worker.scheduled(at('2030-01-11'));
    const after = await list();
    expect(after).toHaveLength(SNAPSHOTS_KEPT);
    expect(after.slice(1)).toEqual(before.slice(0, -1));
    expect((await weeks()).at(-1)).toBe('2030-01-10');
  });

  test('a run cut off before the old one went is finished by the next', async () => {
    furnish('home');
    await worker.scheduled(at(THURSDAY));
    await addOlder(SNAPSHOTS_KEPT);
    await worker.scheduled(at(THURSDAY));
    expect(await weeks()).toHaveLength(SNAPSHOTS_KEPT);
    expect((await list()).map((s) => s.id)).not.toContain(`old-${SNAPSHOTS_KEPT}`);
  });

  test('a failed, partial or empty read leaves the good ones alone', async () => {
    furnish('home');
    await worker.scheduled(at(THURSDAY));
    const good = await list();
    const nextWeek = at('2030-01-10');

    google.firestoreStatus = 503;
    await expect(worker.scheduled(nextWeek)).rejects.toThrow('The cron ended');
    google.firestoreStatus = 200;
    google.breakOff = true;
    await expect(worker.scheduled(nextWeek)).rejects.toThrow('The cron ended');
    google.breakOff = false;
    for (const path of google.documents.keys())
      if (/^households\/home\/(?!members|preferences)/.test(path)) google.documents.delete(path);
    await worker.scheduled(nextWeek);
    google.documents.delete('households/home');
    await worker.scheduled(nextWeek);
    expect(await list()).toEqual(good);
  });

  test('one household’s failure doesn’t stop the next one, and the run reports it', async () => {
    put(`allowlist/${EVE}`, { householdId: 'attic', memberId: 'eve' });
    furnish('attic', { timezone: `Mars/${PRIVATE}` });
    furnish('home');
    await expect(worker.scheduled(at(THURSDAY))).rejects.toThrow('The cron ended');
    expect(await list()).toHaveLength(1);
    expect(await list(EVE)).toEqual([]);
    expect(worker.logs()).toContain('The household’s timezone is not a known one');
  });

  test('a household without data has none', async () => {
    await worker.scheduled(at(THURSDAY));
    expect(await list()).toEqual([]);
  });
});

describe('who may have them', () => {
  test('two households each have their own for the same week', async () => {
    put(`allowlist/${EVE}`, { householdId: 'attic', memberId: 'eve' });
    furnish('home');
    furnish('attic', { name: 'The attic' });
    await worker.scheduled(at(THURSDAY));
    for (const [email, id] of [
      [ANA, 'home'],
      [EVE, 'attic'],
    ] as const) {
      const infos = await list(email);
      expect(infos).toHaveLength(1);
      const { text } = await get(SNAPSHOT_PATHS.one(infos[0]?.id ?? ''), email);
      expect((JSON.parse(text) as HouseholdBackup).data.settings.id).toBe(id);
    }
  });

  test('another household’s snapshot answers like one that doesn’t exist', async () => {
    put(`allowlist/${EVE}`, { householdId: 'attic', memberId: 'eve' });
    furnish('home');
    await worker.scheduled(at(THURSDAY));
    const { id } = await only();
    expect(await list(EVE)).toEqual([]);
    const others = await get(SNAPSHOT_PATHS.one(id), EVE);
    await expectRefused(others, 404, 'not_found');
    const unknown = await get(SNAPSHOT_PATHS.one('no-such-id'), EVE);
    expect(unknown.text).toBe(others.text);
    expect(unknown.status).toBe(others.status);
  });

  test('nobody without a sign-in, and no account that isn’t a member', async () => {
    furnish('home');
    await worker.scheduled(at(THURSDAY));
    const { id } = await only();
    for (const path of [SNAPSHOT_PATHS.list, SNAPSHOT_PATHS.one(id)]) {
      await expectRefused(await get(path, null), 401, 'unauthenticated');
      await expectRefused(await get(path, STRANGER), 403, 'forbidden');
    }
  });

  test.each([
    ['POST', SNAPSHOT_PATHS.list],
    ['DELETE', SNAPSHOT_PATHS.one('some-id')],
    ['GET', '/api/snapshots/'],
    ['GET', '/api/snapshots/a/b'],
    ['GET', '/api/snapshots/%E0%A4%A'],
  ])('%s %s is no address', async (method, path) => {
    await expectRefused(await get(path, ANA, method), 404, 'not_found');
  });
});

test.each([
  ['a changed part', `UPDATE snapshot_parts SET content = 'AAAA' || substr(content, 5)`],
  [
    'a changed byte inside',
    `UPDATE snapshot_parts SET content = substr(content, 1, 99) ||
       CASE substr(content, 100, 1) WHEN 'A' THEN 'B' ELSE 'A' END || substr(content, 101)`,
  ],
  ['a part that is no base64', `UPDATE snapshot_parts SET content = '{"${PRIVATE}":1}'`],
  ['a missing part', 'DELETE FROM snapshot_parts'],
])('with %s it is refused as a whole', async (_what, damage) => {
  furnish('home');
  await worker.scheduled(at(THURSDAY));
  const { id } = await only();
  await sql(damage);
  await expectRefused(await get(SNAPSHOT_PATHS.one(id)), 503, 'unavailable');
  expect(worker.logs()).toContain('A stored snapshot is damaged');
});

// Last, after everything above has been logged.
test('the log has nothing of the household, and no address, token or id', async () => {
  furnish('home');
  await worker.scheduled(at(THURSDAY));
  const { id } = await only();
  const logs = worker.logs();
  expect(logs).toContain('Job snapshot failed');
  for (const secret of [PRIVATE, '@', 'eyJ', 'attic', 'EXAMPLE 1', id])
    expect(logs).not.toContain(secret);
});
