import type { RegistryItem } from '../../registry/collect.ts';

/** Something the service worker listens to: `src/pwa/sw/handlers/<id>.ts`, as the default export. */
export interface ServiceWorkerHandler extends RegistryItem {
  /** Adds its listeners. Called once, while the service worker starts, as browsers require. */
  install(worker: ServiceWorkerGlobalScope): void;
}

export const defineHandler = (handler: ServiceWorkerHandler): ServiceWorkerHandler => handler;
