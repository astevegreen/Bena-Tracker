import type { TimeZone } from '../../src/shared/domain/index.ts';
import { dateInZone } from '../../src/shared/periods/dates.ts';

/**
 * The weekday of each weekly job, 0 for Sunday. The one daily run has 10 ms of CPU on the free plan, for all jobs
 * together, so no run may do two weekly ones:
 * - Keep them at least two days apart. It can be two different days at once, each in some household's timezone.
 * - Keep Sunday free. Clocks change on it, and where the run falls near midnight that can skip or repeat the day.
 */
export const WEEKLY_DAYS = { digest: 1, snapshot: 4 } as const;

/** Whether the run at `now` is the one in which a weekly job serves a household, by the household's own calendar. */
export function isWeeklyDay(job: keyof typeof WEEKLY_DAYS, now: Date, timezone: TimeZone): boolean {
  const today = new Date(`${dateInZone(now, timezone)}T00:00:00Z`);
  return today.getUTCDay() === WEEKLY_DAYS[job];
}
