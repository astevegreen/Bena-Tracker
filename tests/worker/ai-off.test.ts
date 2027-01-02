// A copy of the app without a key: complete, free, and silent towards Google's AI.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AI_PATHS } from '../../src/shared/api/index.ts';
import { type AiWorker, refused, startAiWorker } from './ai-household.ts';

let app: AiWorker;

beforeAll(async () => {
  app = await startAiWorker({ key: false });
});
afterAll(async () => {
  await app?.stop();
});

test('the status says that AI is off', async () => {
  const answer = await app.call(null, 'GET', AI_PATHS.status);
  expect(answer).toMatchObject({ status: 200, body: { enabled: false, dining: false } });
});

test.each([AI_PATHS.purchase, AI_PATHS.coverage, AI_PATHS.dining])(
  '%s is not set up, for anyone, and nothing is sent or counted',
  async (address) => {
    const question = {
      phrase: 'a new kettle',
      scenario: 'my bag is late',
      ruleIds: ['baggage-delay'],
      city: 'Springfield',
    };
    for (const person of ['ana', 'dora', null] as const)
      expect(await app.ask(person, address, question)).toMatchObject(
        refused(501, 'not_configured'),
      );
    expect(app.sent()).toBe(0);
    expect(await app.sql('SELECT * FROM ai_calls')).toEqual([]);
  },
);
