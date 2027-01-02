// Period keys and the days each period covers. Pure calendar arithmetic: turn "now" into a day with `dateInZone`
// first. The key formats are on `PeriodKey` in the domain types.
import type { CapPeriod, Frequency, IsoDate, PeriodKey } from '../domain/index.ts';
import { addDays, addMonths, isIsoDate } from './dates.ts';

export interface PeriodWindow {
  key: PeriodKey;
  firstDay: IsoDate;
  /** The last day it can be used. `null`: it doesn't end. */
  lastDay: IsoDate | null;
  /** The day a fresh one starts. `null`: none will. */
  resetsOn: IsoDate | null;
}

/** The frequencies whose period follows from the date alone (and the card's renewal date). */
export type RecurringFrequency = Exclude<Frequency, 'multi_year' | 'one_time'>;

const pad = (value: number, length: number) => String(value).padStart(length, '0');

function windowBetween(key: PeriodKey, firstDay: IsoDate, resetsOn: IsoDate): PeriodWindow {
  return { key, firstDay, lastDay: addDays(resetsOn, -1), resetsOn };
}

/** The `index`th block of `months` months in a year, counted from 0. */
function monthsWindow(key: PeriodKey, year: string, index: number, months: number): PeriodWindow {
  const firstDay = `${year}-${pad(index * months + 1, 2)}-01`;
  return windowBetween(key, firstDay, addMonths(firstDay, months));
}

/** The day the cardmember year starts in `year`. Read from the renewal day each time, so 29 February comes back. */
function renewalIn(year: number, renewalDate: IsoDate): IsoDate {
  const day = `${pad(year, 4)}-${renewalDate.slice(5)}`;
  return renewalDate.endsWith('-02-29') && !isIsoDate(day) ? `${pad(year, 4)}-02-28` : day;
}

function cardmemberYear(startYear: number, renewalDate: IsoDate): PeriodWindow {
  return windowBetween(
    `CY${pad(startYear, 4)}`,
    renewalIn(startYear, renewalDate),
    renewalIn(startYear + 1, renewalDate),
  );
}

/**
 * The period that `date` falls in. `renewalDate` is any renewal date of the card: only its month and day count, and
 * 29 February falls on the 28th in a common year. It is used for `cardmember_year` alone.
 */
export function periodOn(
  frequency: RecurringFrequency | CapPeriod,
  date: IsoDate,
  renewalDate: IsoDate,
): PeriodWindow {
  const year = date.slice(0, 4);
  const month = Number(date.slice(5, 7)) - 1;
  switch (frequency) {
    case 'monthly':
      return monthsWindow(date.slice(0, 7), year, month, 1);
    case 'quarterly':
      return monthsWindow(quarterKey(date), year, Math.floor(month / 3), 3);
    case 'semi_annual':
      return monthsWindow(`${year}-H${month < 6 ? 1 : 2}`, year, Math.floor(month / 6), 6);
    case 'annual':
      return monthsWindow(year, year, 0, 12);
    case 'cardmember_year': {
      const started = date >= renewalIn(Number(year), renewalDate);
      return cardmemberYear(started ? Number(year) : Number(year) - 1, renewalDate);
    }
  }
}

/** The quarter's key, as rotating categories use it. */
export function quarterKey(date: IsoDate): PeriodKey {
  return `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
}

/** The window a key names. `null` for `ONCE`, a rolling `MY…` key (its end depends on the claims) or a bad key. */
export function windowOfKey(key: PeriodKey, renewalDate: IsoDate): PeriodWindow | null {
  const match =
    /^(?:CY(?<start>\d{4})|(?<year>\d{4})(?:-(?:(?<month>0[1-9]|1[0-2])|Q(?<quarter>[1-4])|H(?<half>[12])))?)$/.exec(
      key,
    );
  const { start, year, month, quarter, half } = match?.groups ?? {};
  if (start !== undefined) return cardmemberYear(Number(start), renewalDate);
  if (year === undefined) return null;
  if (month !== undefined) return monthsWindow(key, year, Number(month) - 1, 1);
  if (quarter !== undefined) return monthsWindow(key, year, Number(quarter) - 1, 3);
  if (half !== undefined) return monthsWindow(key, year, Number(half) - 1, 6);
  return monthsWindow(key, year, 0, 12);
}

/** The key of the rolling window that a claim on `date` opens. */
export function rollingKey(date: IsoDate): PeriodKey {
  return `MY${date}`;
}

export const ONE_TIME_KEY: PeriodKey = 'ONCE';

/**
 * The first day the live ledger query must cover so that every calendar and cardmember period still open today is
 * complete, with last year for comparison: 1 January of the previous year.
 */
export function recentLedgerStart(today: IsoDate): IsoDate {
  return `${pad(Number(today.slice(0, 4)) - 1, 4)}-01-01`;
}
