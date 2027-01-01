// Calendar arithmetic on `YYYY-MM-DD` days, and the only two places where a day meets a clock.
import type { IsoDate, IsoInstant, TimeZone } from '../domain/index.ts';

const todo = (): never => {
  throw new Error('not written yet');
};

/** The calendar day it is at `instant` in `timezone`. Throws a RangeError on an unknown zone or a bad instant. */
export function dateInZone(_instant: Date | IsoInstant, _timezone: TimeZone): IsoDate {
  return todo();
}

/** The instant a day begins in `timezone`. Where the clocks skip midnight, the first instant that is that day. */
export function startOfDayInZone(_date: IsoDate, _timezone: TimeZone): Date {
  return todo();
}

/** Whether `value` is a real calendar day written `YYYY-MM-DD`. */
export function isIsoDate(_value: string): boolean {
  return todo();
}

export function addDays(_date: IsoDate, _days: number): IsoDate {
  return todo();
}

/** The same day of the month `months` later, or that month's last day when it is shorter. */
export function addMonths(_date: IsoDate, _months: number): IsoDate {
  return todo();
}

/** The same day `years` later; 29 February becomes 28 February in a common year. */
export function addYears(_date: IsoDate, _years: number): IsoDate {
  return todo();
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(_from: IsoDate, _to: IsoDate): number {
  return todo();
}
