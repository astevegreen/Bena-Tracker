// The service worker: keeps the built app on the device. Nothing under /api/ or /__/ is ever cached.
import { cacheNames } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { collect } from '../../registry/collect.ts';
import { appPages } from './app-pages.ts';
import { isBuildFile, keepPreviousAssets, previousAsset } from './previous-assets.ts';
import type { ServiceWorkerHandler } from './types.ts';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[];
};

const files = self.__WB_MANIFEST;

precacheAndRoute(files);
cleanupOutdatedCaches();

// After the precache's route, so this one only sees files that are not part of this version.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && isBuildFile(url),
  ({ request }) => previousAsset(caches, request),
);
self.addEventListener('install', (event) => {
  const current = new Set(
    files.map(
      (file) => new URL(typeof file === 'string' ? file : file.url, self.location.href).pathname,
    ),
  );
  // Never in the way of the update itself.
  event.waitUntil(
    keepPreviousAssets(caches, cacheNames.precache, current).catch((error: unknown) => {
      console.warn('The previous version’s files could not be kept', error);
    }),
  );
});

// Also without a connection.
registerRoute(appPages(createHandlerBoundToURL('/index.html')));

const handlers = collect(
  'service worker handler',
  import.meta.glob<ServiceWorkerHandler>('./handlers/*.ts', { eager: true, import: 'default' }),
);
for (const handler of handlers) handler.install(self);
