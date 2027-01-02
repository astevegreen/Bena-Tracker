// Calendar arithmetic on `YYYY-MM-DD` days, and the only two places where a day meets a clock.
import type { IsoDate, IsoInstant, TimeZone } from '../domain/index.ts';

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;

/** Midnight UTC of a day, for arithmetic only. Throws a RangeError on a day that doesn't exist. */
function utcMidnight(date: IsoDate): number {
  if (!isIsoDate(date)) throw new RangeError(`Not a calendar day: ${date}`);
  return Date.parse(`${date}T00:00:00Z`);
}

const toIsoDate = (utcMs: number): IsoDate => new Date(utcMs).toISOString().slice(0, 10);

// Without an offset, `new Date` would read the text in the machine's own zone.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/;

// Making a formatter is slow, and the app only ever uses a zone or two.
const formatters = new Map<TimeZone, Intl.DateTimeFormat>();

function formatterFor(timezone: TimeZone): Intl.DateTimeFormat {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatters.set(timezone, formatter);
  }
  return formatter;
}

/** The calendar day it is at `instant` in `timezone`. Throws a RangeError on an unknown zone or a bad instant. */
export function dateInZone(instant: Date | IsoInstant, timezone: TimeZone): IsoDate {
  if (typeof instant === 'string' && !INSTANT.test(instant)) {
    throw new RangeError(`Not an instant: ${instant}`);
  }
  const parts = formatterFor(timezone).formatToParts(new Date(instant));
  const part = (type: 'year' | 'month' | 'day') => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}

/** The instant a day begins in `timezone`. Where the clocks skip midnight, the first instant that is that day. */
export function startOfDayInZone(date: IsoDate, timezone: TimeZone): Date {
  const midnight = utcMidnight(date);
  // No zone has ever been 16 hours from UTC, so the day begins between these two. Search for where.
  let before = midnight - 16 * HOUR;
  let after = midnight + 16 * HOUR;
  while (after - before > SECOND) {
    const middle = before + Math.floor((after - before) / 2 / SECOND) * SECOND;
    if (dateInZone(new Date(middle), timezone) < date) before = middle;
    else after = middle;
  }
  // Clocks set back just after midnight make the day begin twice, an hour apart: take the first.
  const anHourEarlier = new Date(after - HOUR);
  return dateInZone(anHourEarlier, timezone) === date ? anHourEarlier : new Date(after);
}

/** Whether `value` is a real calendar day written `YYYY-MM-DD`. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  // Some engines roll 30 February over into March instead of refusing it.
  return !Number.isNaN(ms) && toIsoDate(ms) === value;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return toIsoDate(utcMidnight(date) + days * DAY);
}

/** The same day of the month `months` later, or that month's last day when it is shorter. */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const from = new Date(utcMidnight(date));
  const target = new Date(from);
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const lastOfMonth = new Date(target);
  lastOfMonth.setUTCMonth(lastOfMonth.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(from.getUTCDate(), lastOfMonth.getUTCDate()));
  return toIsoDate(target.getTime());
}

/** The same day `years` later; 29 February becomes 28 February in a common year. */
export function addYears(date: IsoDate, years: number): IsoDate {
  return addMonths(date, years * 12);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return (utcMidnight(to) - utcMidnight(from)) / DAY;
}
