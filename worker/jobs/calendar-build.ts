import type { WorkerJob } from '../types.ts';

/** Writes each member's calendar feed, so serving it never reads the household. Not built yet. */
export const calendarBuildJob: WorkerJob = {
  id: 'calendar-build',
  run: () => Promise.resolve(),
};
