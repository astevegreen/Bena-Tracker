import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { AI_PATHS } from '../../src/shared/api/index.ts';
import { type AiWorker, catalog, refused, startAiWorker } from './ai-household.ts';
import { GEMINI_KEY, likely, refusal } from './gemini.ts';

const PHRASE = 'renting a car in Springfield';
const SCENARIO = 'my flight left seven hours late';
const TWO_RULES = ['trip-delay', 'baggage-delay'];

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
  app.gemini.reply = likely({});
});

const purchase = (phrase: unknown = PHRASE) => app.ask('ana', AI_PATHS.purchase, { phrase });
const coverage = (ruleIds: unknown = TWO_RULES, scenario: unknown = SCENARIO) =>
  app.ask('ana', AI_PATHS.coverage, { scenario, ruleIds });
const counted = async () =>
  (await app.sql<{ n: number | null }>('SELECT sum(calls) AS n FROM ai_calls'))[0]?.n ?? 0;
const FAILED = refused(503, 'unavailable');

describe('who may ask', () => {
  test('the status says that a key is there, and not which', async () => {
    expect(await app.call(null, 'GET', AI_PATHS.status)).toEqual({
      status: 200,
      body: { enabled: true, dining: false },
    });
  });

  test.each([AI_PATHS.purchase, AI_PATHS.coverage])('%s is for members alone', async (address) => {
    const question = { phrase: PHRASE, scenario: SCENARIO, ruleIds: TWO_RULES };
    expect(await app.ask(null, address, question)).toMatchObject(refused(401, 'unauthenticated'));
    expect(await app.ask('dora', address, question)).toMatchObject(refused(403, 'forbidden'));
    expect(app.gemini.requests).toEqual([]);
    expect(await counted()).toBe(0);
    expect(await app.ask('ben', address, question)).toMatchObject({ status: 200 });
  });

  test.each([
    ['GET', AI_PATHS.purchase],
    ['POST', AI_PATHS.status],
    ['POST', '/api/ai/constructor'],
    ['POST', '/api/ai/'],
  ])('%s %s is nothing', async (method, address) => {
    const body = method === 'POST' ? { phrase: PHRASE } : undefined;
    expect(await app.call('ana', method, address, body)).toMatchObject(refused(404, 'not_found'));
  });
});

test('dining search is off without a key of its own, because Google charges for it', async () => {
  const question = { city: 'Springfield', wish: 'noodles' };
  const before = app.sent();
  expect(await app.ask('ana', AI_PATHS.dining, question)).toMatchObject(
    refused(501, 'not_configured'),
  );
  expect(app.sent()).toBe(before);
  expect(await counted()).toBe(0);
});

describe('a purchase', () => {
  test('is ranked among the categories of the catalog', async () => {
    app.gemini.reply = likely({ 'car-rental': 0.91, travel: 0.06, flights: 0.02 });
    expect(await purchase()).toEqual({
      status: 200,
      body: {
        categories: [
          { categoryId: 'car-rental', probability: 0.91 },
          { categoryId: 'travel', probability: 0.06 },
        ],
      },
    });
    const [sent, ...others] = app.gemini.requests;
    expect(others).toEqual([]);
    expect(sent?.input).toBe(PHRASE);
    const options = Object.keys(sent?.questions.category?.criteria ?? {});
    expect(options.toSorted()).toEqual(
      [...Object.keys(catalog.categories), 'no-purchase'].toSorted(),
    );
  });

  test('comes back with at most a few categories', async () => {
    const ids = Object.keys(catalog.categories).slice(0, 8);
    app.gemini.reply = likely(Object.fromEntries(ids.map((id) => [id, 0.12])));
    expect((await purchase()).body).toEqual({
      categories: ids.slice(0, 5).map((categoryId) => ({ categoryId, probability: 0.12 })),
    });
  });

  test('that is none gets no category', async () => {
    app.gemini.reply = likely({ 'no-purchase': 0.97 });
    expect(await purchase('what a lovely day')).toEqual({ status: 200, body: { categories: [] } });
  });

  test('can’t bring a category that isn’t in the catalog', async () => {
    app.gemini.reply = () =>
      JSON.parse(
        `{"answers":{"category":{"type":"choice","choice":"casino","probabilities":
         {"casino":0.9,"__proto__":0.8,"constructor":0.7,"dining":0.5,"<b>gas</b>":0.4}}}}`,
      );
    expect((await purchase()).body).toEqual({
      categories: [{ categoryId: 'dining', probability: 0.5 }],
    });
  });
});

describe('coverage', () => {
  test('ranks the rules that were asked about, and no others', async () => {
    app.gemini.reply = likely({ 'Baggage delay': 0.3, 'Trip delay': 0.96, 'Cell phone': 0.99 });
    expect(await coverage()).toEqual({
      status: 200,
      body: {
        rules: [
          { ruleId: 'trip-delay', probability: 0.96 },
          { ruleId: 'baggage-delay', probability: 0.3 },
        ],
      },
    });
    const sent = app.gemini.requests[0];
    expect(sent?.input).toBe(SCENARIO);
    expect(Object.values(sent?.questions ?? {}).map((q) => q.type)).toEqual(['noul', 'noul']);
  });

  test('asks once about a rule named twice, and never about an unknown one', async () => {
    const ruleIds = ['trip-delay', 'made-up', '__proto__', 'constructor', 'trip-delay'];
    expect((await coverage(ruleIds)).body).toEqual({
      rules: [{ ruleId: 'trip-delay', probability: 0.004 }],
    });
    expect(Object.keys(app.gemini.requests[0]?.questions ?? {})).toHaveLength(1);
  });

  test('without a known rule asks nobody', async () => {
    expect(await coverage(['made-up'])).toEqual({ status: 200, body: { rules: [] } });
    expect(app.gemini.requests).toEqual([]);
    expect(await counted()).toBe(0);
  });

  test('can’t bring a rule that wasn’t asked about', async () => {
    app.gemini.reply = () => ({
      answers: {
        'rule-0': { type: 'noul', noul: 0.4 },
        'rule-2': { type: 'noul', noul: 0.9 },
        'cell-phone': { type: 'noul', noul: 0.9 },
      },
    });
    expect((await coverage()).body).toEqual({
      rules: [{ ruleId: 'trip-delay', probability: 0.4 }],
    });
  });

  test('takes every rule of the catalog in one question', async () => {
    const all = Object.keys(catalog.protections);
    expect((await coverage(all)).body).toMatchObject({
      rules: all.map((ruleId) => ({ ruleId })),
    });
    expect(app.gemini.requests).toHaveLength(1);
  });
});

describe('a question', () => {
  test.each([
    ['no JSON', AI_PATHS.purchase, '{"phrase":'],
    ['a list', AI_PATHS.purchase, '[]'],
    ['nothing', AI_PATHS.purchase, {}],
    ['only spaces', AI_PATHS.purchase, { phrase: ' \n\t ' }],
    ['a number', AI_PATHS.purchase, { phrase: 7 }],
    ['a long phrase', AI_PATHS.purchase, { phrase: 'x'.repeat(201) }],
    ['a large body', AI_PATHS.purchase, { phrase: 'tea', more: 'x'.repeat(17_000) }],
    ['no scenario', AI_PATHS.coverage, { ruleIds: TWO_RULES }],
    ['a long scenario', AI_PATHS.coverage, { scenario: 'x'.repeat(501), ruleIds: TWO_RULES }],
    ['no rules', AI_PATHS.coverage, { scenario: SCENARIO }],
    ['an empty list of rules', AI_PATHS.coverage, { scenario: SCENARIO, ruleIds: [] }],
    ['rules that are no text', AI_PATHS.coverage, { scenario: SCENARIO, ruleIds: [{}] }],
    [
      'too many rules',
      AI_PATHS.coverage,
      { scenario: SCENARIO, ruleIds: Array.from({ length: 101 }, (_, i) => `rule-${i}`) },
    ],
  ])('with %s is refused, and costs no call', async (_what, address, body) => {
    expect(await app.ask('ana', address, body)).toMatchObject(refused(400, 'invalid'));
    expect(app.gemini.requests).toEqual([]);
    expect(await counted()).toBe(0);
  });

  test('leaves addresses and long numbers behind', async () => {
    await purchase(
      'dinner\nwith ana@example.com, card 4111 1111-1111 1111, call +1 (555) 010-9999',
    );
    await purchase('2 tickets for 120 dollars');
    expect(app.gemini.requests.map((r) => r.input)).toEqual([
      'dinner with card , call',
      '2 tickets for 120 dollars',
    ]);
    expect(await purchase('ana@example.com')).toMatchObject(refused(400, 'invalid'));
  });

  test('carries nothing but itself and the public catalog', async () => {
    await purchase();
    await coverage();
    // All that is left of the requests without the catalog's own words, the instructions and the question.
    const [first, second] = app.gemini.requests;
    expect(Object.keys(first ?? {}).toSorted()).toEqual(['input', 'model', 'questions']);
    expect([first?.input, second?.input]).toEqual([PHRASE, SCENARIO]);
    const sent = JSON.stringify(app.gemini.requests);
    for (const secret of ['example.com', 'householdId', 'memberId', '"ana"', '"home"', GEMINI_KEY])
      expect(sent).not.toContain(secret);
  });
});

describe('a model that misbehaves', () => {
  const never = () => new Promise<never>(() => {});
  /** It starts an answer and never ends it. */
  const stalls = () =>
    new Response(
      new ReadableStream({
        start: (controller) => controller.enqueue(new TextEncoder().encode('{"answers":')),
      }),
    );

  test.each<[string, () => unknown]>([
    ['blocks the text', () => refusal(400, `Blocked: ${PHRASE}`, 'safety')],
    ['is over its limit', () => refusal(429, 'Quota of project made-up-project')],
    ['refuses the key', () => refusal(403, `Key ${GEMINI_KEY} of made-up-project`)],
    ['is down', () => new Response('<html>502</html>', { status: 502 })],
    [
      'sends it elsewhere',
      () => new Response(null, { status: 307, headers: { location: 'https://x.example.com/' } }),
    ],
    ['answers in prose', () => new Response(`Sure! ${PHRASE} is travel.`)],
    ['answers nothing', () => new Response(null)],
    ['answers null', () => null],
    ['answers a list', () => []],
    ['forgets the question', () => ({ answers: {} })],
    ['answers with text', () => ({ answers: { category: 'dining', 'rule-0': 'yes' } })],
    [
      'answers with no real probabilities',
      () => ({
        answers: {
          category: { probabilities: { dining: '0.9', gas: 7, travel: -1, hotels: null } },
          'rule-0': { noul: 1.5 },
          'rule-1': { noul: '1' },
        },
      }),
    ],
    ['never stops', () => new Response(`{"answers":"${'x'.repeat(300_000)}"}`)],
  ])('%s: the answer is a clean failure', async (_what, reply) => {
    app.gemini.reply = reply;
    const before = app.worker.logs().length;
    expect(await purchase()).toMatchObject(FAILED);
    expect(await coverage()).toMatchObject(FAILED);
    // Each was asked once, and counts although it failed.
    expect(app.gemini.requests).toHaveLength(2);
    expect(await counted()).toBe(2);
    expect(app.worker.logs().slice(before)).not.toContain(PHRASE);
  });

  test.each([
    ['doesn’t answer', never],
    ['stalls halfway', stalls],
  ])('%s: a shopper waits no longer than a moment', async (_what, reply) => {
    await purchase(); // So that signing in isn't measured.
    app.gemini.reply = reply;
    const began = performance.now();
    expect(await purchase()).toMatchObject(FAILED);
    const took = performance.now() - began;
    expect(took).toBeGreaterThan(1400);
    expect(took).toBeLessThan(4000);
  });

  test('doesn’t answer: someone who looks up a protection waits a little longer', async () => {
    await coverage(); // So that signing in isn't measured.
    app.gemini.reply = never;
    const began = performance.now();
    expect(await coverage()).toMatchObject(FAILED);
    const took = performance.now() - began;
    expect(took).toBeGreaterThan(3900);
    expect(took).toBeLessThan(8000);
  });
});

// Last, over everything above.
test('no question, answer, member or key is in a log or an error', () => {
  const logs = app.worker.logs();
  // Something was logged, or this would prove nothing.
  expect(logs).toContain('Gemini decisions answered 429');
  for (const text of [logs, app.answers.join('\n')])
    for (const secret of [
      GEMINI_KEY,
      PHRASE,
      SCENARIO,
      'example.com',
      'made-up-project',
      'Blocked',
    ])
      expect(text).not.toContain(secret);
  // Nor an error that nobody expected.
  expect(logs).not.toMatch(/Error|at .*\.ts/);
});
