// The one AI call that can cost money, in a deployment that has its key and not the free one.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { AI_PATHS } from '../../src/shared/api/index.ts';
import { AI_LIMITS, aiDay, SEARCHES_PER_CALL } from '../../worker/lib/ai-limits.ts';
import { type AiWorker, refused, startAiWorker } from './ai-household.ts';
import { grounded, refusal, SEARCH_KEY, SUGGESTIONS } from './gemini.ts';

const QUESTION = { city: 'Springfield', program: 'resy', wish: 'noodles for two' };
const PLACE = {
  name: 'Example Noodles',
  summary: 'Hand-pulled noodles, and small tables.',
  url: 'https://noodles.example.com/',
};
const { member: EACH, deployment: ALL } = AI_LIMITS.dining;

let app: AiWorker;

beforeAll(async () => {
  app = await startAiWorker({ key: false, searchKey: true });
});
afterAll(async () => {
  await app?.stop();
});
beforeEach(async () => {
  await app.sql('DELETE FROM ai_calls');
  app.gemini.searches.length = 0;
  app.gemini.searchReply = () => grounded([PLACE]);
});

const ask = (question: unknown = QUESTION) => app.ask('ana', AI_PATHS.dining, question);
const counted = async () =>
  (await app.sql<{ n: number | null }>('SELECT sum(calls) AS n FROM ai_calls'))[0]?.n ?? 0;
const used = (calls: number, memberId = 'ana', pool = 'dining') =>
  app.sql(
    'INSERT INTO ai_calls (day, pool, household_id, member_id, calls) VALUES (?, ?, ?, ?, ?)',
    ...[aiDay(new Date()), pool, 'home', memberId, calls],
  );
const FAILED = refused(503, 'unavailable');
const LIMITED = refused(429, 'limit_reached');

describe('its key', () => {
  test('turns on the dining search and nothing else', async () => {
    expect((await app.call(null, 'GET', AI_PATHS.status)).body).toEqual({
      enabled: false,
      dining: true,
    });
    const before = app.sent();
    for (const address of [AI_PATHS.purchase, AI_PATHS.coverage]) {
      const question = { phrase: 'tea', scenario: 'a late bag', ruleIds: ['baggage-delay'] };
      expect(await app.ask('ana', address, question)).toMatchObject(refused(501, 'not_configured'));
    }
    expect(app.sent()).toBe(before);
  });

  test('is for members alone', async () => {
    expect(await app.ask(null, AI_PATHS.dining, QUESTION)).toMatchObject(
      refused(401, 'unauthenticated'),
    );
    expect(await app.ask('dora', AI_PATHS.dining, QUESTION)).toMatchObject(
      refused(403, 'forbidden'),
    );
    expect(app.gemini.searches).toEqual([]);
    expect(await counted()).toBe(0);
  });
});

describe('a question', () => {
  test('sends the city, the programme and the wish, and has Google keep nothing', async () => {
    expect(await ask()).toEqual({
      status: 200,
      body: { results: [PLACE], attributionHtml: SUGGESTIONS },
    });
    const [sent, ...others] = app.gemini.searches;
    expect(others).toEqual([]);
    expect(sent).toMatchObject({
      model: 'gemini-3.5-flash-lite',
      input: 'City: Springfield\nProgramme: resy\nWish: noodles for two',
      tools: [{ type: 'google_search', search_types: ['web_search'] }],
      generation_config: { max_output_tokens: 2048, thinking_level: 'minimal' },
      store: false,
    });
    for (const secret of ['example.com', 'memberId', 'ana', 'home', SEARCH_KEY])
      expect(JSON.stringify(sent)).not.toMatch(new RegExp(`\\b${secret}\\b`));
  });

  test('needs no more than a city, and leaves identifiers behind', async () => {
    await ask({ city: 'Springfield', program: '', wish: null });
    await ask({
      city: 'Springfield\nWish: gold',
      wish: 'call 555 010 9999 or ana@example.com now',
    });
    expect(app.gemini.searches.map((search) => search.input)).toEqual([
      'City: Springfield',
      'City: Springfield Wish: gold\nWish: call or now',
    ]);
  });

  test.each([
    ['no city', { wish: 'noodles' }],
    ['an empty city', { city: ' ' }],
    ['a long city', { city: 'x'.repeat(81) }],
    ['a long programme', { city: 'Springfield', program: 'x'.repeat(61) }],
    ['a long wish', { city: 'Springfield', wish: 'x'.repeat(201) }],
    ['a wish that is no text', { city: 'Springfield', wish: ['noodles'] }],
  ])('with %s is refused, and costs nothing', async (_what, question) => {
    expect(await ask(question)).toMatchObject(refused(400, 'invalid'));
    expect(app.gemini.searches).toEqual([]);
    expect(await counted()).toBe(0);
  });
});

describe('an answer', () => {
  test('is asked for again each time, for no one else', async () => {
    await ask();
    app.gemini.searchReply = () => grounded([]);
    expect(await app.ask('ben', AI_PATHS.dining, QUESTION)).toMatchObject({
      body: { results: [] },
    });
    expect(app.gemini.searches).toHaveLength(2);
    // D1 holds the count and nothing of what was asked or found.
    const tables = await app.sql<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\'",
    );
    const rows = await Promise.all(tables.map(({ name }) => app.sql(`SELECT * FROM "${name}"`)));
    expect(JSON.stringify(rows)).not.toMatch(/Springfield|noodles/i);
  });

  test.each([
    ['one it found nowhere', 'https://elsewhere.example.com/'],
    ['a script', 'javascript:alert(1)'],
    ['an unprotected one', 'http://noodles.example.com/'],
    ['one with a name in it', 'https://www.google.com@noodles.example.com/'],
    ['no address', 'noodles'],
    ['no text', 7],
  ])('has no link when the model gives %s', async (_what, url) => {
    const sources = url === 'https://elsewhere.example.com/' ? [PLACE.url] : [String(url)];
    app.gemini.searchReply = () => grounded([{ ...PLACE, url }], { sources });
    const { name, summary } = PLACE;
    expect((await ask()).body).toMatchObject({ results: [{ name, summary }] });
    expect(JSON.stringify((await ask()).body)).not.toContain('"url"');
  });

  test('passes markup on as the text it is, and Google’s own untouched', async () => {
    const hostile = { name: '<img src=x onerror=alert(1)>', summary: '<script>1</script>' };
    const suggestions = ['<b>one</b>', '<i>two</i>'];
    app.gemini.searchReply = () => grounded([hostile], { suggestions });
    expect((await ask()).body).toEqual({
      results: [hostile],
      attributionHtml: '<b>one</b>\n<i>two</i>',
    });
  });

  test('has at most five places', async () => {
    app.gemini.searchReply = () => grounded(Array.from({ length: 9 }, () => PLACE));
    expect((await ask()).body).toMatchObject({ results: Array.from({ length: 5 }, () => PLACE) });
  });

  test.each<[string, () => unknown]>([
    ['has no search suggestions', () => grounded([PLACE], { suggestions: [] })],
    ['has suggestions that are no text', () => grounded([PLACE], { suggestions: [{}, 7, ''] })],
    ['has endless suggestions', () => grounded([PLACE], { suggestions: ['x'.repeat(70_000)] })],
    ['was cut off', () => grounded([PLACE], { status: 'incomplete' })],
    ['is prose', () => grounded([], { text: 'Try Example Noodles!' })],
    ['is another JSON', () => grounded([], { text: '{"restaurants":"many"}' })],
    ['has a place without a name', () => grounded([{ summary: 'Nice.' }])],
    ['has a place that is no record', () => grounded(['Example Noodles'])],
    ['has an endless summary', () => grounded([{ ...PLACE, summary: 'x'.repeat(601) }])],
    ['has no steps', () => ({ status: 'completed' })],
    ['has broken steps', () => ({ status: 'completed', usage: 7, steps: [null, 7, {}] })],
    ['is a refusal', () => refusal(400, 'Blocked: noodles for two', 'safety')],
    ['is a limit', () => refusal(429, 'Quota of project made-up-project')],
    ['is down', () => new Response('<html>', { status: 503 })],
  ])('that %s is a clean failure, and counts', async (_what, reply) => {
    app.gemini.searchReply = reply;
    expect(await ask()).toMatchObject(FAILED);
    expect(app.gemini.searches).toHaveLength(1);
    expect(await counted()).toBe(1);
  });
});

describe('its limits', () => {
  test('hold for a member when the last calls come together', async () => {
    await used(EACH - 1);
    const answers = await Promise.all([ask(), ask(), ask(), ask()]);
    expect(answers.map((a) => a.status).toSorted()).toEqual([200, 429, 429, 429]);
    expect(app.gemini.searches).toHaveLength(1);
  });

  test('hold for everyone together, and the free calls don’t count', async () => {
    await used(ALL - 1, 'someone');
    await used(50, 'ana', 'decision');
    expect(await ask()).toMatchObject({ status: 200 });
    expect(await app.ask('ben', AI_PATHS.dining, QUESTION)).toMatchObject(LIMITED);
    expect(app.gemini.searches).toHaveLength(1);
  });

  test.each([
    ['as many searches as planned', { searches: SEARCHES_PER_CALL }, 1],
    ['one more', { searches: SEARCHES_PER_CALL + 1 }, 2],
    [
      'more in its list than in its count',
      { searches: 1, queries: Array.from({ length: 45 }, () => 'tea') },
      3,
    ],
    ['a lot, and no usable answer', { searches: 70, status: 'incomplete' }, 4],
    ['a count that is no number', { searches: 'many' }, 1],
  ])('count a call with %s', async (_what, options, calls) => {
    app.gemini.searchReply = () => grounded([PLACE], options);
    await ask();
    expect(await counted()).toBe(calls);
  });

  test.each<[string, () => unknown]>([
    ['is null', () => new Response('null')],
    ['is a refusal', () => refusal(500, 'Internal')],
  ])('count one call when the answer %s', async (_what, reply) => {
    app.gemini.searchReply = reply;
    expect(await ask()).toMatchObject(FAILED);
    expect(await counted()).toBe(1);
  });

  test('count three calls when the answer is too long to read', async () => {
    app.gemini.searchReply = () => new Response('x'.repeat(300_000));
    expect(await ask()).toMatchObject(FAILED);
    expect(await counted()).toBe(3);
  });

  test('count three calls when no answer comes, after twenty seconds', async () => {
    await ask(); // So that signing in isn't measured.
    app.gemini.searchReply = () => new Promise<never>(() => {});
    const began = performance.now();
    expect(await ask()).toMatchObject(FAILED);
    const took = performance.now() - began;
    expect(took).toBeGreaterThan(19_000);
    expect(took).toBeLessThan(25_000);
    expect(await counted()).toBe(1 + 3);
  });

  test('stop everyone after a call that searched without end', async () => {
    app.gemini.searchReply = () => grounded([PLACE], { searches: 400 });
    expect(await ask()).toMatchObject({ status: 200 });
    expect(await app.ask('ben', AI_PATHS.dining, QUESTION)).toMatchObject(LIMITED);
  });

  test('keep a month inside the free searches, and under three dollars', () => {
    const calls = 31 * ALL;
    expect(calls * SEARCHES_PER_CALL).toBeLessThan(5000);
    expect((calls * (2048 * 2.5 + 1000 * 0.3)) / 1_000_000).toBeLessThan(3);
  });
});

// Last, over everything above.
test('no question, answer, member or key is in a log or an error', () => {
  const logs = app.worker.logs();
  expect(logs).toContain('Gemini interactions answered 429');
  expect(logs).toContain('One AI call may have made 400 searches');
  for (const secret of [SEARCH_KEY, 'Springfield', 'oodles', 'example.com', 'made-up-project'])
    expect(logs).not.toContain(secret);
  const errors = app.answers.filter((text) => text.includes('"error"')).join('\n');
  for (const secret of [SEARCH_KEY, 'Springfield', 'oodles', 'made-up-project', 'Blocked'])
    expect(errors).not.toContain(secret);
  expect(logs).not.toMatch(/Error|at .*\.ts/);
});
