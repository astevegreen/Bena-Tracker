import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { CAPTURE_RETENTION_DAYS } from '../../src/shared/api/index.ts';
import type { Env } from '../../worker/env.ts';
import { pruneJob } from '../../worker/jobs/prune.ts';
import { startTestWorker, type TestWorker } from './harness.ts';

/** When the cron runs. */
const NOW = new Date('2030-03-04T09:00:00.000Z');
const daysBefore = (days: number, ms = 0) =>
  new Date(NOW.getTime() - days * 86_400_000 + ms).toISOString();

let worker: TestWorker;

beforeAll(async () => {
  // Without secrets and without an answer to any request: the job needs neither.
  worker = await startTestWorker({ main: 'tests/worker/capture-entry.ts' });
});
afterAll(async () => {
  await worker?.stop();
});
beforeEach(async () => {
  await sql('DELETE FROM captures');
});

async function sql(text: string, ...values: unknown[]): Promise<Record<string, unknown>[]> {
  const body = JSON.stringify({ sql: text, values });
  const response = await worker.fetch('/api/test-sql', { method: 'POST', body });
  if (!response.ok) throw new Error(`This SQL failed: ${text}`);
  return (await response.json()) as Record<string, unknown>[];
}

const store = (id: string, capturedAt: string, handledAt: string | null) =>
  sql(
    `INSERT INTO captures (id, token_id, household_id, member_id, merchant, amount_cents, captured_at, handled_at, outcome)
     VALUES (?1, 'token', 'home', 'ana', 'Shop', 100, ?2, ?3, iif(?3 IS NULL, NULL, 'confirmed'))`,
    id,
    capturedAt,
    handledAt,
  );
const left = async () => (await sql('SELECT id FROM captures ORDER BY id')).map((row) => row.id);

test('deletes a handled capture once its days are over, and never one that waits', async () => {
  const long = daysBefore(300);
  await store('a waiting', long, null);
  await store('b handled today', long, NOW.toISOString());
  await store('c a moment short', long, daysBefore(CAPTURE_RETENTION_DAYS, 1));
  await store('d exactly', long, daysBefore(CAPTURE_RETENTION_DAYS));
  await store('e long ago', long, daysBefore(200));
  const kept = ['a waiting', 'b handled today', 'c a moment short'];

  await worker.scheduled(NOW);
  expect(await left()).toEqual(kept);
  // A second run on the same day, as Cloudflare may do.
  await worker.scheduled(NOW);
  expect(await left()).toEqual(kept);
  // And the next one after some were lost.
  await worker.scheduled(new Date(NOW.getTime() + 31 * 86_400_000));
  expect(await left()).toEqual(['a waiting']);
});

test('never asks for the households', async () => {
  const run = vi.fn(() => Promise.resolve());
  const env = { DB: { prepare: () => ({ bind: () => ({ run }) }) } } as unknown as Env;
  const households = vi.fn(() => Promise.resolve([]));
  await pruneJob.run({ env, now: NOW, households });
  expect(run).toHaveBeenCalled();
  expect(households).not.toHaveBeenCalled();
});

test('a failure is reported', async () => {
  const failing = { bind: () => ({ run: () => Promise.reject(new Error('made up')) }) };
  const env = { DB: { prepare: () => failing } } as unknown as Env;
  const input = { env, now: NOW, households: () => Promise.resolve([]) };
  await expect(pruneJob.run(input)).rejects.toThrow('not pruned');
});

// The free plan counts every row a query looks at.
test.each([
  ['pruning', "DELETE FROM captures WHERE handled_at <= '2030'", 'captures_handled (handled_at<?)'],
  [
    'counting what waits',
    "SELECT count(*) FROM captures WHERE token_id = 'a' AND handled_at IS NULL",
    'captures_pending_by_token (token_id=?)',
  ],
  [
    'finding a token',
    "SELECT id, last_used_on FROM capture_tokens WHERE token_hash = 'a'",
    'capture_tokens USING INDEX sqlite_autoindex_capture_tokens_2 (token_hash=?)',
  ],
  [
    'a member’s tokens',
    "SELECT count(*) FROM capture_tokens WHERE household_id = 'a' AND member_id = 'b'",
    'capture_tokens_by_member (household_id=? AND member_id=?)',
  ],
  [
    'the inbox',
    `SELECT id FROM captures WHERE household_id = 'a' AND member_id = 'b' AND handled_at IS NULL
     ORDER BY captured_at DESC, rowid DESC LIMIT 9`,
    'captures_inbox (household_id=? AND member_id=?)',
  ],
])('%s reads through its index', async (_what, query, index) => {
  const plan = (await sql(`EXPLAIN QUERY PLAN ${query}`)).map((row) => String(row.detail));
  expect(plan).toEqual([expect.stringContaining(index)]);
});
