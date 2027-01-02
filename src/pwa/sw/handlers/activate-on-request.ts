import { defineHandler } from '../types.ts';

/** A new version waits until the page asks for it, so nothing reloads under someone's hands. */
export default defineHandler({
  id: 'activate-on-request',
  order: 10,
  install: (worker) => {
    worker.addEventListener('message', (event) => {
      if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING')
        event.waitUntil(worker.skipWaiting());
    });
  },
});
