// The service worker: keeps the built app on the device. Nothing under /api/ or /__/ is ever cached.
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { collect } from '../../registry/collect.ts';
import type { ServiceWorkerHandler } from './types.ts';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; revision: string | null }[];
};

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Every address of the app is the same page, also without a connection.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/__\//],
  }),
);

const handlers = collect(
  'service worker handler',
  import.meta.glob<ServiceWorkerHandler>('./handlers/*.ts', { eager: true, import: 'default' }),
);
for (const handler of handlers) handler.install(self);
