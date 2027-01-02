import type { WorkerJob } from '../types.ts';

/** Once a week, keeps a copy of the household. Not built yet. */
export const snapshotJob: WorkerJob = {
  id: 'snapshot',
  run: () => Promise.resolve(),
};
