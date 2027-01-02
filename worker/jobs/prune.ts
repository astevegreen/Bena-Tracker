import type { Env } from '../env.ts';
import { pruneAiCalls } from '../lib/ai-limits.ts';
import { pruneCaptures } from '../lib/capture-inbox.ts';
import type { WorkerJob } from '../types.ts';

/**
 * One for each table that gets too old. Each deletes what is past its date by `now`, in D1 alone and through an index,
 * so that a repeated run finds nothing to do and a lost one is made up for by the next.
 */
const PRUNERS: readonly ((env: Env, now: Date) => Promise<void>)[] = [pruneCaptures, pruneAiCalls];

/**
 * Deletes what is no longer needed. It never asks for the households: that reading is the costly part of a run, and a
 * run without another job for it has no need of it.
 */
export const pruneJob: WorkerJob = {
  id: 'prune',
  run: async ({ env, now }) => {
    const results = await Promise.allSettled(PRUNERS.map((prune) => prune(env, now)));
    const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    if (failures.length > 0) throw new AggregateError(failures, 'Some tables were not pruned');
  },
};
