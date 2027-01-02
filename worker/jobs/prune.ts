import type { WorkerJob } from '../types.ts';

/** Deletes handled captures and old counters. Not built yet. */
export const pruneJob: WorkerJob = {
  id: 'prune',
  run: () => Promise.resolve(),
};
