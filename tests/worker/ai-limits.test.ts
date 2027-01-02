import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { AI_PATHS } from '../../src/shared/api/index.ts';
import { AI_LIMITS, aiDay } from '../../worker/lib/ai-limits.ts';
import { type AiWorker, refused, startAiWorker } from './ai-household.ts';

const { member: EACH, deployment: ALL } = AI_LIMITS.decision;
const ANA = { householdId: 'home', memberId: 'ana' };
const QUESTION = { phrase: 'a new kettle' };

let app: AiWorker;

beforeAll(async () => {
  app = await startAiWorker();
});
afterAll(async () => {
  await app?.stop();
});
beforeEach(async () => {
  await app.sql('DELETE FROM ai_calls');
  app.gemini.requests.length = 0;
});

/** Calls already made, without making them. */
const used = (calls: number, member = ANA, day = aiDay(new Date()), pool = 'decision') =>
  app.sql(
    'INSERT INTO ai_calls (day, pool, household_id, member_id, calls) VALUES (?, ?, ?, ?, ?)',
    ...[day, pool, member.householdId, member.memberId, calls],
  );
const askAtOnce = (person: 'ana' | 'ben', times: number) =>
  Promise.all(Array.from({ length: times }, () => app.ask(person, AI_PATHS.purchase, QUESTION)));
const statuses = (answers: { status: number }[]) => answers.map((a) => a.status).toSorted();

test('the limits leave Google’s free amount far away, and one member can’t use up the day', () => {
  expect(ALL).toBeLessThanOrEqual(10_000 / 10);
  expect(EACH).toBeLessThan(ALL);
});

describe('a member’s limit', () => {
  test('holds when the last calls come together', async () => {
    await used(EACH - 2);
    expect(statuses(await askAtOnce('ana', 8))).toEqual([200, 200, 429, 429, 429, 429, 429, 429]);
    expect(app.gemini.requests).toHaveLength(2);
    expect(await app.sql('SELECT calls FROM ai_calls')).toEqual([{ calls: EACH }]);
  });

  test('is for purchases and coverage together, and says so in its answer', async () => {
    await used(EACH);
    const coverage = { scenario: 'my bag is late', ruleIds: ['baggage-delay'] };
    expect(await app.ask('ana', AI_PATHS.coverage, coverage)).toMatchObject(
      refused(429, 'limit_reached'),
    );
    expect(app.gemini.requests).toEqual([]);
  });

  test('leaves the others theirs, also one with the same id in another household', async () => {
    await used(EACH);
    expect(await app.ask('ben', AI_PATHS.purchase, QUESTION)).toMatchObject({ status: 200 });
    expect(await app.ask('cleo', AI_PATHS.purchase, QUESTION)).toMatchObject({ status: 200 });
  });
});

describe('the deployment’s limit', () => {
  test('holds when different members use the last calls together', async () => {
    await used(ALL - 3, { householdId: 'elsewhere', memberId: 'someone' });
    const answers = await Promise.all([askAtOnce('ana', 4), askAtOnce('ben', 4)]);
    expect(statuses(answers.flat())).toEqual([200, 200, 200, 429, 429, 429, 429, 429]);
    expect(app.gemini.requests).toHaveLength(3);
  });

  test('also stops a member who has called before', async () => {
    await used(1);
    await used(ALL - 1, { householdId: 'elsewhere', memberId: 'someone' });
    expect(await app.ask('ana', AI_PATHS.purchase, QUESTION)).toMatchObject(
      refused(429, 'limit_reached'),
    );
  });
});

describe('the day', () => {
  test.each([
    // Midnight in California in winter, and an hour after it in summer.
    ['2030-01-15T07:59:59Z', '2030-01-15T08:00:00Z'],
    ['2030-07-15T07:59:59Z', '2030-07-15T08:00:00Z'],
  ])('ends about when Google’s does: %s is used up, %s is new', async (before, after) => {
    await used(EACH, ANA, aiDay(new Date(before)));
    expect(await app.count(ANA, before)).toBe(429);
    expect(await app.count(ANA, after)).toBe(204);
    // Midnight UTC changes nothing.
    expect(await app.count(ANA, before.replace(/T.*/, 'T00:00:00Z'))).toBe(429);
  });
});

describe('what is stored', () => {
  test('is a number for each member and day', async () => {
    await app.ask('ana', AI_PATHS.purchase, QUESTION);
    await app.ask('ana', AI_PATHS.purchase, QUESTION);
    expect(await app.sql('SELECT * FROM ai_calls')).toEqual([
      {
        day: aiDay(new Date()),
        pool: 'decision',
        household_id: 'home',
        member_id: 'ana',
        calls: 2,
      },
    ]);
  });

  test('is deleted after its day, and today’s never', async () => {
    const now = new Date('2030-03-04T09:00:00Z');
    for (const day of ['2029-12-31', '2030-03-02', '2030-03-03', '2030-03-04'])
      await used(1, ANA, day);
    const days = async () =>
      (await app.sql('SELECT day FROM ai_calls ORDER BY day')).map((row) => row.day);
    await app.worker.scheduled(now);
    expect(await days()).toEqual(['2030-03-03', '2030-03-04']);
    await app.worker.scheduled(now);
    expect(await days()).toEqual(['2030-03-03', '2030-03-04']);
  });

  // The free plan counts every row a query looks at.
  test.each([
    ['counting', "SELECT sum(calls) FROM ai_calls WHERE day = 'a' AND pool = 'b'"],
    ['pruning', "DELETE FROM ai_calls WHERE day < '2030'"],
  ])('%s reads only the rows it needs', async (_what, query) => {
    const plan = (await app.sql(`EXPLAIN QUERY PLAN ${query}`)).map((row) => String(row.detail));
    expect(plan).toEqual([expect.stringMatching(/^SEARCH ai_calls USING .*\(day[=<]\?/)]);
  });
});
