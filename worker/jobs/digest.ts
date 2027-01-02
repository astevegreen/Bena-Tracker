import type { WorkerJob } from '../types.ts';

/** Once a week, tells subscribed devices what resets or expires soon. Not built yet. */
export const digestJob: WorkerJob = {
  id: 'digest',
  run: () => Promise.resolve(),
};
