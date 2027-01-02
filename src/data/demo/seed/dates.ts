// Every date in the demo counts back or forward from today, so the demo is always current.
import type { IsoDate, IsoInstant } from '../../../shared/domain/index.ts';
import { addDays, startOfDayInZone } from '../../../shared/periods/dates.ts';
import { periodOn, type RecurringFrequency } from '../../../shared/periods/periods.ts';

export const DEMO_TIMEZONE = 'America/Chicago';

export const AVERY = 'demo-avery';
export const JORDAN = 'demo-jordan';

/** The start of a day in the demo's zone: never later than now, for a day up to today. */
export const instantOn = (day: IsoDate): IsoInstant =>
  startOfDayInZone(day, DEMO_TIMEZONE).toISOString();

/** A day about `daysAgo` before today that is still in the current period. */
export function thisPeriod(
  frequency: RecurringFrequency,
  today: IsoDate,
  daysAgo: number,
  renewalDate: IsoDate = today,
): IsoDate {
  const { firstDay } = periodOn(frequency, today, renewalDate);
  const day = addDays(today, -daysAgo);
  return day > firstDay ? day : firstDay;
}

/** A day about `daysBeforeEnd` before the end of the period before the current one. */
export function lastPeriod(
  frequency: RecurringFrequency,
  today: IsoDate,
  daysBeforeEnd: number,
  renewalDate: IsoDate = today,
): IsoDate {
  const end = addDays(periodOn(frequency, today, renewalDate).firstDay, -1);
  const { firstDay } = periodOn(frequency, end, renewalDate);
  const day = addDays(end, -daysBeforeEnd);
  return day > firstDay ? day : firstDay;
}
