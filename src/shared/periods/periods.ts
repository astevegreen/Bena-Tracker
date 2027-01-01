// Period keys and the days each period covers. Pure calendar arithmetic: turn "now" into a day with `dateInZone`
// first. The key formats are on `PeriodKey` in the domain types.
import type { CapPeriod, Frequency, IsoDate, PeriodKey } from '../domain/index.ts';

const todo = (): never => {
  throw new Error('not written yet');
};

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

/**
 * The period that `date` falls in. `renewalDate` is any renewal date of the card: only its month and day count, and
 * 29 February falls on the 28th in a common year. It is used for `cardmember_year` alone.
 */
export function periodOn(
  _frequency: RecurringFrequency | CapPeriod,
  _date: IsoDate,
  _renewalDate: IsoDate,
): PeriodWindow {
  return todo();
}

/** The quarter's key, as rotating categories use it. */
export function quarterKey(_date: IsoDate): PeriodKey {
  return todo();
}

/** The window a key names. `null` for `ONCE`, a rolling `MY…` key (its end depends on the claims) or a bad key. */
export function windowOfKey(_key: PeriodKey, _renewalDate: IsoDate): PeriodWindow | null {
  return todo();
}

/** The key of the rolling window that a claim on `date` opens. */
export function rollingKey(_date: IsoDate): PeriodKey {
  return todo();
}

export const ONE_TIME_KEY: PeriodKey = 'ONCE';

/**
 * The first day the live ledger query must cover so that every calendar and cardmember period still open today is
 * complete, with last year for comparison: 1 January of the previous year.
 */
export function recentLedgerStart(_today: IsoDate): IsoDate {
  return todo();
}
