import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { PUSH_PATHS } from '../../src/shared/api/index.ts';
import { MAX_DEVICES } from '../../worker/routes/push.ts';
import { JAMIE, ROBIN, type Setup, startSetup } from './calendar-household.ts';
import { PushService, vapidVars } from './push-devices.ts';

const SUBSCRIPTIONS = PUSH_PATHS.subscriptions;
const vars = vapidVars();
const service = new PushService();

let setup: Setup;
let bare: Setup;

beforeAll(async () => {
  [setup, bare] = await Promise.all([startSetup({ vars }), startSetup()]);
});
beforeEach(async () => {
  await Promise.all([setup.reset(), bare.reset()]);
});
afterAll(async () => {
  await Promise.all([setup?.worker.stop(), bare?.worker.stop()]);
});

const register = (email: string, subscription: unknown) =>
  setup.as(email, 'POST', SUBSCRIPTIONS, subscription);
const unregister = (email: string, endpoint: unknown) =>
  setup.as(email, 'DELETE', SUBSCRIPTIONS, { endpoint });
const stored = () =>
  setup.sql('SELECT member_id, endpoint, p256dh, auth FROM push_devices ORDER BY registered_at');
const code = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code;

test('a member gets the public key', async () => {
  const response = await setup.as(ROBIN, 'GET', PUSH_PATHS.key);
  expect(await response.json()).toBe(vars.VAPID_PUBLIC_KEY);
});

test.each([
  ['GET', PUSH_PATHS.key],
  ['POST', SUBSCRIPTIONS],
  ['DELETE', SUBSCRIPTIONS],
])('%s %s is for members alone', async (method, path) => {
  const body = method === 'GET' ? undefined : service.subscribe().subscription;
  const init = { method, ...(body && { body: JSON.stringify(body) }) };
  expect((await setup.worker.fetch(path, init)).status).toBe(401);
  expect((await setup.as('stranger@example.com', method, path, body)).status).toBe(403);
  expect(await stored()).toEqual([]);
});

test('there is no list, and no other address', async () => {
  expect((await setup.as(ROBIN, 'GET', SUBSCRIPTIONS)).status).toBe(404);
  expect((await setup.as(ROBIN, 'GET', '/api/push/other')).status).toBe(404);
});

describe('a device', () => {
  test('is registered, updated and unregistered', async () => {
    const { endpoint, keys } = service.subscribe().subscription;
    expect((await register(ROBIN, { endpoint, keys, expirationTime: null })).status).toBe(204);
    expect(await stored()).toEqual([{ member_id: 'robin', endpoint, ...keys }]);

    const renewed = service.subscribe().subscription.keys;
    expect((await register(ROBIN, { endpoint, keys: renewed })).status).toBe(204);
    expect(await stored()).toEqual([{ member_id: 'robin', endpoint, ...renewed }]);

    expect((await unregister(ROBIN, endpoint)).status).toBe(204);
    expect(await stored()).toEqual([]);
    expect((await unregister(ROBIN, endpoint)).status).toBe(204);
  });

  test('belongs to the last one who registered it, and only they can remove it', async () => {
    const shared = service.subscribe().subscription;
    await register(ROBIN, shared);
    await register(JAMIE, shared);
    expect(await stored()).toMatchObject([{ member_id: 'jamie' }]);
    // The answer doesn't tell that it is someone else's.
    expect((await unregister(ROBIN, shared.endpoint)).status).toBe(204);
    expect(await stored()).toMatchObject([{ member_id: 'jamie' }]);
    await unregister(JAMIE, shared.endpoint);
    expect(await stored()).toEqual([]);
  });

  test("over the limit, the member's own oldest one goes", async () => {
    const jamies = service.subscribe().subscription;
    await register(JAMIE, jamies);
    const mine = Array.from({ length: MAX_DEVICES + 1 }, () => service.subscribe().subscription);
    for (const subscription of mine.slice(0, MAX_DEVICES)) await register(ROBIN, subscription);
    // The first one shows that it is still in use, so the second is the oldest.
    await register(ROBIN, mine[0]);
    await register(ROBIN, mine[MAX_DEVICES]);
    const left = (await stored()).map(({ endpoint }) => endpoint);
    const expected = [jamies, mine[0], ...mine.slice(2)].map((s) => s?.endpoint);
    expect(left.toSorted()).toEqual(expected.toSorted());
  });
});

describe('what is no subscription is refused', () => {
  const good = service.subscribe().subscription;
  const offCurve = Buffer.concat([Buffer.of(4), Buffer.alloc(64, 1)]).toString('base64url');

  test.each([
    ['nothing', undefined],
    ['null', null],
    ['no endpoint', { keys: good.keys }],
    ['no keys', { endpoint: good.endpoint }],
    ['keys that are null', { endpoint: good.endpoint, keys: null }],
    ['an address that is no push service', { ...good, endpoint: 'https://push.example.com/x' }],
    ['a plain http address', { ...good, endpoint: good.endpoint.replace('https', 'http') }],
    ['an endless address', { ...good, endpoint: good.endpoint + 'x'.repeat(2048) }],
    ['a short secret', { ...good, keys: { ...good.keys, auth: 'AAAA' } }],
    ['a short key', { ...good, keys: { ...good.keys, p256dh: 'AAAA' } }],
    ['a key that is no point of the curve', { ...good, keys: { ...good.keys, p256dh: offCurve } }],
    ['a huge body', { ...good, more: 'x'.repeat(5000) }],
  ])('%s', async (_what, body) => {
    const response = await register(ROBIN, body);
    expect(response.status).toBe(400);
    expect(await code(response)).toBe('invalid');
    expect(await stored()).toEqual([]);
  });

  test('text that is no JSON, without repeating it', async () => {
    const response = await setup.worker.fetch(SUBSCRIPTIONS, {
      method: 'POST',
      headers: { authorization: `Bearer ${await setup.google.idToken(ROBIN)}` },
      body: good.endpoint,
    });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain('fcm');
  });

  test('an endpoint to remove that is no text', async () => {
    expect((await unregister(ROBIN, 7)).status).toBe(400);
  });
});

test('without the keys in the deployment it says so, and a device can still be removed', async () => {
  const { subscription } = service.subscribe();
  const answers = [
    await bare.as(ROBIN, 'GET', PUSH_PATHS.key),
    await bare.as(ROBIN, 'POST', SUBSCRIPTIONS, subscription),
  ];
  for (const answer of answers) {
    expect(answer.status).toBe(501);
    expect(await code(answer)).toBe('not_configured');
  }
  const { endpoint } = subscription;
  expect((await bare.as(ROBIN, 'DELETE', SUBSCRIPTIONS, { endpoint })).status).toBe(204);
});

test('no endpoint was logged', () => {
  expect(setup.worker.logs() + bare.worker.logs()).not.toContain('fcm.googleapis.com');
});
