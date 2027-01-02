import { CAPTURE_PATHS } from '../../src/shared/api/index.ts';
import type { WorkerRoute } from '../types.ts';
import { notBuilt } from '../lib/respond.ts';

/** The capture inbox and its tokens. The wire format is in `src/shared/api/capture.ts`. */
export const captureRoute: WorkerRoute = {
  id: 'capture',
  paths: [CAPTURE_PATHS.post, CAPTURE_PATHS.inbox, CAPTURE_PATHS.tokens],
  handle: () => Promise.reject(notBuilt('Quick capture')),
};
