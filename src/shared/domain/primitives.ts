// The small value types every other domain file builds on. Plain strings and numbers, so they survive JSON,
// Firestore and D1 unchanged; the comments say what each may hold.

/** A calendar date, `YYYY-MM-DD`. Always a day in the household's timezone, never an instant. */
export type IsoDate = string;

/** An instant in UTC, as `Date.prototype.toISOString` writes it. */
export type IsoInstant = string;

/** An IANA zone name, such as `America/New_York`. */
export type TimeZone = string;

/** US dollars in whole cents, so sums and atomic increments stay exact. */
export type Cents = number;

/**
 * Names one period of one frequency. Safe as a Firestore document ID and as a map key.
 *
 * - month `2027-03`, quarter `2027-Q1`, half `2027-H1`, calendar year `2027`
 * - cardmember year `CY2027`: the one that starts in 2027. The year alone, so correcting a renewal date by a few
 *   days keeps the claims already logged.
 * - rolling multi-year `MY2027-05-03`: the window that a claim on that day opened
 * - one-time `ONCE`
 */
export type PeriodKey = string;

export type MemberId = string;
export type HouseholdId = string;
export type CardInstanceId = string;
/** `<issuer>/<card>`: the catalog file's path under `catalog/cards/`, without `.json`. */
export type CardTemplateId = string;
/** Unique within one card template. */
export type BenefitId = string;
export type EventId = string;
/** A file name under `catalog/categories/`, without `.json`. */
export type CategoryId = string;
/** A file name under `catalog/currencies/`, without `.json`. */
export type CurrencyId = string;

/**
 * A partial edit. A key that is absent stays as it is; an optional key set to `null` is cleared. A required key
 * can't be cleared, and the id can't be changed.
 */
export type Patch<T> = {
  [K in Exclude<keyof T, 'id'>]?: undefined extends T[K] ? Exclude<T[K], undefined> | null : T[K];
};
