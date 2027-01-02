// A new version takes the old one's files out of the cache, and the deployment no longer has them. A tab that is
// still running the old version loads its lazy parts by file name, so those files are kept until the next update.

import { registerRoute } from 'workbox-routing';

export const PREVIOUS_ASSETS = 'bena-previous-assets';

/** Where the build puts its files. Each name holds a hash, so a name never changes its content. */
export const isBuildFile = (url: URL): boolean => url.pathname.startsWith('/assets/');

/**
 * Called while a new version installs: copies the build files in `from` that the new version no longer has.
 * `current` holds the new version's paths.
 */
export async function keepPreviousAssets(
  storage: CacheStorage,
  from: string,
  current: ReadonlySet<string>,
): Promise<void> {
  const precache = await storage.open(from);
  const old = (await precache.keys()).filter((request) => {
    const url = new URL(request.url);
    return isBuildFile(url) && !current.has(url.pathname);
  });
  // Nothing outgoing, as on a first install or a retried one: what was kept before stays.
  if (old.length === 0) return;
  await storage.delete(PREVIOUS_ASSETS);
  const previous = await storage.open(PREVIOUS_ASSETS);
  await Promise.all(
    old.map(async (request) => {
      const response = await precache.match(request);
      if (response) await previous.put(request, response);
    }),
  );
}

export async function previousAsset(storage: CacheStorage, request: Request): Promise<Response> {
  const kept = await storage.match(request, { cacheName: PREVIOUS_ASSETS, ignoreVary: true });
  return kept ?? fetch(request);
}

/** The part of the worker's global this needs. */
interface Installing {
  location: { href: string };
  caches: CacheStorage;
  addEventListener(
    type: 'install',
    listener: (event: { waitUntil(done: Promise<unknown>): void }) => void,
  ): void;
}

/**
 * Adds both halves to a starting worker. Call it after the precache's route, so that the route added here only
 * sees files that are not part of this version. `files` is the precache's list, `from` its cache's name.
 */
export function keepOldTabsWorking(
  worker: Installing,
  files: readonly (string | { url: string })[],
  from: string,
): void {
  registerRoute(
    ({ url, sameOrigin }) => sameOrigin && isBuildFile(url),
    ({ request }) => previousAsset(worker.caches, request),
  );
  worker.addEventListener('install', (event) => {
    const current = new Set(
      files.map(
        (file) =>
          new URL(typeof file === 'string' ? file : file.url, worker.location.href).pathname,
      ),
    );
    // Never in the way of the update itself.
    event.waitUntil(
      keepPreviousAssets(worker.caches, from, current).catch((error: unknown) => {
        console.warn('The previous version’s files could not be kept', error);
      }),
    );
  });
}
