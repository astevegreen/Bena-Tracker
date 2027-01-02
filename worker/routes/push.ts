import type { WorkerRoute } from '../types.ts';
import { notBuilt } from '../lib/respond.ts';

/** Push subscriptions. The wire format is in `src/shared/api/push.ts`. */
export const pushRoute: WorkerRoute = {
  id: 'push',
  paths: ['/api/push/'],
  handle: () => Promise.reject(notBuilt('Push')),
};
