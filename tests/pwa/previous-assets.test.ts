import { afterEach, expect, test, vi } from 'vitest';
import {
  isBuildFile,
  keepOldTabsWorking,
  keepPreviousAssets,
  PREVIOUS_ASSETS,
  previousAsset,
} from '../../src/pwa/sw/previous-assets.ts';

const routes = vi.hoisted(() => vi.fn());
vi.mock('workbox-routing', () => ({ registerRoute: routes }));

const ORIGIN = 'https://app.example.com';

/** Caches by name, each a map from address to body. */
function fakeStorage() {
  const caches = new Map<string, Map<string, string>>();
  const open = (name: string) => {
    const entries = caches.get(name) ?? new Map<string, string>();
    caches.set(name, entries);
    return entries;
  };
  const storage = {
    open: (name: string) => {
      const entries = open(name);
      return Promise.resolve({
        keys: () => Promise.resolve([...entries.keys()].map((url) => ({ url }))),
        match: ({ url }: Request) => {
          const body = entries.get(url);
          return Promise.resolve(body === undefined ? undefined : new Response(body));
        },
        put: async ({ url }: Request, response: Response) => {
          entries.set(url, await response.text());
        },
      });
    },
    delete: (name: string) => Promise.resolve(caches.delete(name)),
    match: async ({ url }: Request, { cacheName }: { cacheName: string }) => {
      const body = caches.get(cacheName)?.get(url);
      return body === undefined ? undefined : new Response(body);
    },
  } as unknown as CacheStorage;
  const fill = (name: string, paths: string[]) => {
    for (const path of paths) open(name).set(ORIGIN + path, `body of ${path}`);
  };
  const paths = (name: string) =>
    [...(caches.get(name)?.keys() ?? [])].map((u) => new URL(u).pathname);
  return { storage, fill, paths };
}

const request = (path: string) => ({ url: ORIGIN + path }) as Request;

afterEach(() => vi.unstubAllGlobals());

test('only the build’s files count', () => {
  expect(isBuildFile(new URL('/assets/index-a1.js', ORIGIN))).toBe(true);
  expect(isBuildFile(new URL('/api/assets/x', ORIGIN))).toBe(false);
  expect(isBuildFile(new URL('/__/auth/handler', ORIGIN))).toBe(false);
});

test('keeps the files the new version no longer has, and only those', async () => {
  const { storage, fill, paths } = fakeStorage();
  fill('precache', ['/assets/data-old.js', '/assets/same.js', '/index.html']);

  await keepPreviousAssets(storage, 'precache', new Set(['/assets/same.js', '/index.html']));

  expect(paths(PREVIOUS_ASSETS)).toEqual(['/assets/data-old.js']);
  const kept = await previousAsset(storage, request('/assets/data-old.js'));
  expect(await kept.text()).toBe('body of /assets/data-old.js');
});

test('the next update drops what the one before kept', async () => {
  const { storage, fill, paths } = fakeStorage();
  fill(PREVIOUS_ASSETS, ['/assets/oldest.js']);
  fill('precache', ['/assets/old.js']);

  await keepPreviousAssets(storage, 'precache', new Set(['/assets/new.js']));

  expect(paths(PREVIOUS_ASSETS)).toEqual(['/assets/old.js']);
});

test('with nothing outgoing, what was kept stays', async () => {
  const { storage, fill, paths } = fakeStorage();
  fill(PREVIOUS_ASSETS, ['/assets/old.js']);
  fill('precache', ['/assets/new.js']);

  await keepPreviousAssets(storage, 'precache', new Set(['/assets/new.js']));

  expect(paths(PREVIOUS_ASSETS)).toEqual(['/assets/old.js']);
});

test('a file that was not kept comes from the network', async () => {
  const { storage } = fakeStorage();
  const fetched = vi.fn(() => Promise.resolve(new Response('from the network')));
  vi.stubGlobal('fetch', fetched);

  const response = await previousAsset(storage, request('/assets/unknown.js'));

  expect(await response.text()).toBe('from the network');
});

test('a starting worker keeps the outgoing files and answers for them', async () => {
  const { storage, fill, paths } = fakeStorage();
  fill('precache', ['/assets/old.js', '/assets/same.js', '/assets/new.js']);
  let install!: (event: { waitUntil(done: Promise<unknown>): void }) => void;
  const worker = {
    location: { href: `${ORIGIN}/sw.js` },
    caches: storage,
    addEventListener: (_: 'install', listener: typeof install) => {
      install = listener;
    },
  };

  keepOldTabsWorking(worker, [{ url: 'assets/same.js' }, 'assets/new.js'], 'precache');
  let done: Promise<unknown> | undefined;
  install({
    waitUntil: (promise) => {
      done = promise;
    },
  });
  await done;
  expect(paths(PREVIOUS_ASSETS)).toEqual(['/assets/old.js']);

  const [matches, answer] = routes.mock.calls[0] as [
    (options: { url: URL; sameOrigin: boolean }) => boolean,
    (options: { request: Request }) => Promise<Response>,
  ];
  expect(matches({ url: new URL('/assets/old.js', ORIGIN), sameOrigin: true })).toBe(true);
  expect(matches({ url: new URL('/assets/old.js', ORIGIN), sameOrigin: false })).toBe(false);
  expect(matches({ url: new URL('/api/x', ORIGIN), sameOrigin: true })).toBe(false);
  const response = await answer({ request: request('/assets/old.js') });
  expect(await response.text()).toBe('body of /assets/old.js');
});
