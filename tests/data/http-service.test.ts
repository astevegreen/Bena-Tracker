import { expect, it, vi } from 'vitest';
import { createHttpService } from '../../src/data/http/service.ts';
import type { HouseholdService } from '../../src/data/service.ts';
import { SERVICE_ERROR_STATUS, ServiceError } from '../../src/shared/api/index.ts';

function setup(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answer());
  const service = createHttpService({ getIdToken: () => Promise.resolve('id-token'), fetch });
  return { fetch, service };
}
const none = () => new Response(null, { status: 204 });
const subscription = { endpoint: 'https://push.example.com/1', keys: { p256dh: 'p', auth: 'a' } };

type Call = (service: HouseholdService) => Promise<unknown>;

const reads: [string, string, Call, unknown?][] = [
  ['GET', '/api/captures', (s) => s.captures.list()],
  ['GET', '/api/capture-tokens', (s) => s.captureTokens.list()],
  ['POST', '/api/capture-tokens', (s) => s.captureTokens.create('Phone'), { label: 'Phone' }],
  ['GET', '/api/calendar-subscription', (s) => s.calendar.status()],
  ['POST', '/api/calendar-subscription', (s) => s.calendar.create()],
  ['GET', '/api/push/key', (s) => s.push.publicKey()],
  ['GET', '/api/snapshots', (s) => s.snapshots.list()],
  ['GET', '/api/snapshots/a%2Fb', (s) => s.snapshots.download('a/b')],
  ['GET', '/api/ai/status', (s) => s.ai.status()],
  [
    'POST',
    '/api/ai/purchase',
    (s) => s.ai.interpretPurchase({ phrase: 'tacos' }),
    { phrase: 'tacos' },
  ],
  [
    'POST',
    '/api/ai/coverage',
    (s) => s.ai.matchCoverage({ scenario: 'lost bag', ruleIds: ['bags'] }),
    { scenario: 'lost bag', ruleIds: ['bags'] },
  ],
  [
    'POST',
    '/api/ai/dining',
    (s) => s.ai.discoverDining({ city: 'Springfield' }),
    { city: 'Springfield' },
  ],
];
const writes: typeof reads = [
  [
    'DELETE',
    '/api/captures/a%20b?outcome=confirmed',
    (s) => s.captures.resolve('a b', 'confirmed'),
  ],
  ['DELETE', '/api/capture-tokens/t1', (s) => s.captureTokens.revoke('t1')],
  ['DELETE', '/api/calendar-subscription', (s) => s.calendar.revoke()],
  ['POST', '/api/push/subscriptions', (s) => s.push.register(subscription), subscription],
  [
    'DELETE',
    '/api/push/subscriptions',
    (s) => s.push.unregister(subscription.endpoint),
    { endpoint: subscription.endpoint },
  ],
];

function expectRequest(
  fetch: ReturnType<typeof setup>['fetch'],
  method: string,
  path: string,
  body: unknown,
) {
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe(path);
  expect(init?.method).toBe(method);
  const headers = new Headers(init?.headers);
  expect(headers.get('authorization')).toBe('Bearer id-token');
  expect(headers.get('content-type')).toBe(body === undefined ? null : 'application/json');
  expect(init?.body).toBe(body === undefined ? undefined : JSON.stringify(body));
}

it.each(reads)('%s %s returns the body as it is', async (method, path, call, body) => {
  const { fetch, service } = setup(() => Response.json({ the: 'answer' }));
  expect(await call(service)).toEqual({ the: 'answer' });
  expectRequest(fetch, method, path, body);
});

it.each(writes)('%s %s expects no body', async (method, path, call, body) => {
  const { fetch, service } = setup(none);
  expect(await call(service)).toBeUndefined();
  expectRequest(fetch, method, path, body);
});

it.each(Object.entries(SERVICE_ERROR_STATUS))('passes on the error %s', async (code, status) => {
  const { service } = setup(() => Response.json({ error: { code, message: 'Why' } }, { status }));
  const error = await service.captures.list().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ServiceError);
  expect(error).toMatchObject({ code, message: 'Why' });
});

it.each([
  ['an error page', () => new Response('<h1>Bad gateway</h1>', { status: 502 })],
  ['a code it does not know', () => Response.json({ error: { code: 'odd' } }, { status: 400 })],
  [
    'offline, which no server can say',
    () => Response.json({ error: { code: 'offline', message: '' } }, { status: 503 }),
  ],
  ['an error that is null', () => Response.json(null, { status: 500 })],
  ['a page instead of JSON', () => new Response('<!doctype html>')],
])('calls %s unavailable', async (_, answer) => {
  await expect(setup(answer).service.captures.list()).rejects.toMatchObject({
    name: 'ServiceError',
    code: 'unavailable',
  });
});

it('does not take a page for a done write', async () => {
  const { service } = setup(() => new Response('<!doctype html>'));
  await expect(service.calendar.revoke()).rejects.toMatchObject({ code: 'unavailable' });
});

it('reports a failed connection as offline', async () => {
  const { service } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
  await expect(service.ai.status()).rejects.toMatchObject({
    name: 'ServiceError',
    code: 'offline',
  });
});

it.each([
  ['auth/network-request-failed', 'offline'],
  ['auth/user-token-expired', 'unauthenticated'],
])('reports the token error %s as %s, and sends nothing', async (code, expected) => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const service = createHttpService({
    getIdToken: () => Promise.reject(Object.assign(new Error('no token'), { code })),
    fetch,
  });
  await expect(service.ai.status()).rejects.toMatchObject({ name: 'ServiceError', code: expected });
  expect(fetch).not.toHaveBeenCalled();
});

it('uses the global fetch when none is given', async () => {
  const fetch = vi.fn(async () => Response.json({ enabled: true, dining: false }));
  vi.stubGlobal('fetch', fetch);
  const service = createHttpService({ getIdToken: () => Promise.resolve('id-token') });
  expect(await service.ai.status()).toEqual({ enabled: true, dining: false });
  vi.unstubAllGlobals();
});
