// A deployment with both keys: the free one and the billed one never stand in for each other.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AI_PATHS } from '../../src/shared/api/index.ts';
import { type AiWorker, startAiWorker } from './ai-household.ts';
import { GEMINI_KEY, SEARCH_KEY } from './gemini.ts';

let app: AiWorker;

beforeAll(async () => {
  app = await startAiWorker({ key: true, searchKey: true });
});
afterAll(async () => {
  await app?.stop();
});

test('each question goes out with its own key, and counts for its own limit', async () => {
  expect(await app.call(null, 'GET', AI_PATHS.status)).toEqual({
    status: 200,
    body: { enabled: true, dining: true },
  });
  await app.ask('ana', AI_PATHS.purchase, { phrase: 'tea' });
  await app.ask('ana', AI_PATHS.coverage, { scenario: 'late', ruleIds: ['baggage-delay'] });
  expect(app.gemini.keys).toEqual([GEMINI_KEY, GEMINI_KEY]);
  await app.ask('ana', AI_PATHS.dining, { city: 'Springfield' });
  expect(app.gemini.keys).toEqual([GEMINI_KEY, GEMINI_KEY, SEARCH_KEY]);
  expect([app.gemini.requests.length, app.gemini.searches.length]).toEqual([2, 1]);
  expect(await app.sql('SELECT pool, calls FROM ai_calls ORDER BY pool')).toEqual([
    { pool: 'decision', calls: 2 },
    { pool: 'dining', calls: 1 },
  ]);
});
