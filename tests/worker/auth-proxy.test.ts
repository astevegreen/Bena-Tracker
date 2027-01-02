import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Env } from '../../worker/env.ts';
import { authProxyRoute } from '../../worker/routes/auth-proxy.ts';
import { startTestWorker, type TestWorker } from './harness.ts';

const PROJECT = 'demo-example';
const UPSTREAM = `https://${PROJECT}.firebaseapp.com`;

let worker: TestWorker;
let bare: TestWorker;
let requests: { method: string; url: string; headers: Headers; body: string }[] = [];
let respond: () => Response | Promise<Response>;

beforeAll(async () => {
  [worker, bare] = await Promise.all([
    startTestWorker({
      vars: { FIREBASE_PROJECT_ID: PROJECT },
      outbound: async (request) => {
        requests.push({
          method: request.method,
          url: request.url,
          headers: new Headers([...request.headers]),
          body: await request.text(),
        });
        return await respond();
      },
    }),
    startTestWorker(),
  ]);
});

beforeEach(() => {
  requests = [];
  respond = () => new Response('the helper page', { headers: { 'content-type': 'text/html' } });
});

afterAll(async () => {
  await Promise.all([worker?.stop(), bare?.stop()]);
});

const get = (path: string, init?: RequestInit) =>
  worker.fetch(path, { redirect: 'manual', ...init });

describe('the sign-in pages', () => {
  test("come from the project's own address, with the query as it was", async () => {
    const response = await get('/__/auth/handler?state=a%2Fb&code=made%20up');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html');
    expect(await response.text()).toBe('the helper page');
    expect(requests.map((r) => r.url)).toEqual([
      `${UPSTREAM}/__/auth/handler?state=a%2Fb&code=made%20up`,
    ]);
  });

  test('a form that is posted back reaches them', async () => {
    const type = 'application/x-www-form-urlencoded';
    await get('/__/auth/handler', {
      method: 'POST',
      headers: { 'content-type': type },
      body: 'state=x&code=y',
    });
    expect(requests[0]).toMatchObject({ method: 'POST', body: 'state=x&code=y' });
    expect(requests[0]?.headers.get('content-type')).toBe(type);
  });

  test('get no cookie, no token and no address of who asks', async () => {
    await get('/__/auth/iframe', {
      headers: {
        authorization: 'Bearer made-up',
        cookie: 'session=made-up',
        'x-forwarded-for': '192.0.2.1',
        referer: 'https://app.example.com/private',
        'accept-language': 'de',
      },
    });
    const headers = requests[0]?.headers;
    for (const name of ['authorization', 'cookie', 'x-forwarded-for', 'referer'])
      expect(headers?.get(name), name).toBeNull();
    expect(headers?.get('accept-language')).toBe('de');
  });

  test('keep their headers, without those that would speak for the whole app', async () => {
    respond = () =>
      new Response('x', {
        headers: {
          'cache-control': 'max-age=1800',
          etag: '"1"',
          'content-security-policy': "default-src 'self'",
          'set-cookie': 'a=b; Domain=example.com',
          'strict-transport-security': 'max-age=31556926; includeSubDomains; preload',
          'alt-svc': 'h3=":443"',
        },
      });
    const { headers } = await get('/__/auth/handler.js');
    expect(headers.get('cache-control')).toBe('max-age=1800');
    expect(headers.get('etag')).toBe('"1"');
    expect(headers.get('content-security-policy')).toBe("default-src 'self'");
    for (const name of ['set-cookie', 'strict-transport-security', 'alt-svc'])
      expect(headers.get(name), name).toBeNull();
  });

  test('a page that has not changed needs no body', async () => {
    respond = () => new Response(null, { status: 304, headers: { etag: '"1"' } });
    const response = await get('/__/auth/handler.js', { headers: { 'if-none-match': '"1"' } });
    expect(response.status).toBe(304);
    expect(requests[0]?.headers.get('if-none-match')).toBe('"1"');
  });

  test('pass on as they arrive, not once they are complete', async () => {
    let finish: () => void = () => undefined;
    respond = () => {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      void writer.write(new TextEncoder().encode('first'));
      finish = () => void writer.close();
      return new Response(readable, { headers: { 'content-type': 'text/event-stream' } });
    };
    const response = await get('/__/auth/handler');
    const reader = response.body?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toBe('first');
    finish();
    expect((await reader?.read())?.done).toBe(true);
  });
});

describe('no way out', () => {
  test.each([
    ['/__/auth/links', '/__/auth/links'],
    [`${UPSTREAM}/__/auth/handler?a=1#b`, '/__/auth/handler?a=1#b'],
    // A path that starts with two slashes would be another host, if it were sent on as a path.
    [`${UPSTREAM}//elsewhere.example.net/x`, '//elsewhere.example.net/x'],
  ])('a redirect to %s stays on this address', async (location, path) => {
    respond = () => new Response(null, { status: 302, headers: { location } });
    const response = await get('/__/auth/handler');
    expect(response.status).toBe(302);
    const target = response.headers.get('location') ?? '';
    expect(new URL(target).host).toBe('app.example.com');
    expect(target.endsWith(`app.example.com${path}`)).toBe(true);
  });

  test.each([
    'https://elsewhere.example.net/',
    '//elsewhere.example.net/',
    `http://${PROJECT}.firebaseapp.com/`,
    `${UPSTREAM}.example.net/`,
    'javascript:alert(1)',
    'https://[',
  ])('a redirect to %s is refused', async (location) => {
    respond = () => new Response(null, { status: 302, headers: { location } });
    const response = await get('/__/auth/handler');
    expect(response.status).toBe(503);
    expect(response.headers.get('location')).toBeNull();
  });

  test.each([
    '/__/auth//elsewhere.example.net/x',
    '/__/auth/@elsewhere.example.net/',
    '/__/auth/https://elsewhere.example.net/',
    '/__/auth/%2e%2e/%2e%2e/x',
    '/__/auth/x?url=https://elsewhere.example.net/',
  ])('%s asks no other host', async (path) => {
    await get(path);
    for (const { url } of requests) expect(new URL(url).origin).toBe(UPSTREAM);
  });

  test('other methods are refused', async () => {
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS'])
      expect((await get('/__/auth/handler', { method })).status).toBe(405);
    expect((await get('/__/firebase/init.json', { method: 'POST' })).status).toBe(405);
    // Also when much is still on its way.
    const body = new Uint8Array(1024 * 1024);
    for (let i = 0; i < 5; i++)
      expect((await get('/__/auth/handler', { method: 'PUT', body })).status).toBe(405);
    expect(requests).toEqual([]);
  });
});

describe("the project's settings", () => {
  test('are passed on', async () => {
    respond = () => Response.json({ projectId: PROJECT });
    expect(await (await get('/__/firebase/init.json')).json()).toEqual({ projectId: PROJECT });
    expect(requests[0]?.url).toBe(`${UPSTREAM}/__/firebase/init.json`);
  });

  test('that Firebase does not have yet count as not set up', async () => {
    respond = () => new Response('<h1>Site Not Found</h1>', { status: 404 });
    const response = await get('/__/firebase/init.json');
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ error: { code: 'not_configured' } });
  });

  test('are the only file of that folder', async () => {
    const response = await get('/__/firebase/13.0.0/firebase-app.js');
    expect(response.status).toBe(404);
    expect(requests).toEqual([]);
  });
});

test('a failure on the way is a plain error, without the address and its sign-in code', async () => {
  vi.stubGlobal('fetch', (url: URL) => Promise.reject(new Error(`No route to ${url.href}`)));
  const asked = Promise.resolve(
    authProxyRoute.handle(
      new Request('https://app.example.com/__/auth/handler?code=made-up-code'),
      { FIREBASE_PROJECT_ID: PROJECT } as unknown as Env,
      {} as ExecutionContext,
    ),
  );
  const error: unknown = await asked.catch((e: unknown) => e);
  vi.unstubAllGlobals();
  expect(error).toMatchObject({ code: 'unavailable' });
  expect((error as Error).cause).toBeUndefined();
  expect((error as Error).message).not.toContain('made-up-code');
});

test('without a project, sign-in is not set up and the app is still there', async () => {
  for (const path of ['/__/auth/handler', '/__/firebase/init.json']) {
    const response = await bare.fetch(path);
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ error: { code: 'not_configured' } });
  }
  expect((await bare.fetch('/')).status).toBe(200);
});
