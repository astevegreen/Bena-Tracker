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
import { keepOldTabsWorking } from './previous-assets.ts';
import type { ServiceWorkerHandler } from './types.ts';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[];
};

const files = self.__WB_MANIFEST;

precacheAndRoute(files);
cleanupOutdatedCaches();

// After the precache's route: the files of the version before this one.
keepOldTabsWorking(self, files, cacheNames.precache);

// Also without a connection.
registerRoute(appPages(createHandlerBoundToURL('/index.html')));

const handlers = collect(
  'service worker handler',
  import.meta.glob<ServiceWorkerHandler>('./handlers/*.ts', { eager: true, import: 'default' }),
);
for (const handler of handlers) handler.install(self);
