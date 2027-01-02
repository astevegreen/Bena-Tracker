// Closing, reopening and changing the product of an account, and whether a record of one may be deleted.
import type {
  CardInstance,
  HouseholdData,
  IsoDate,
  LedgerEvent,
  Patch,
} from '../shared/domain/index.ts';
import { addDays, isIsoDate } from '../shared/periods/dates.ts';

/** The first day of the product the account is now. */
function currentSince(card: CardInstance): IsoDate {
  const last = (card.previousTemplates ?? [])
    .map((past) => past.until)
    .toSorted()
    .at(-1);
  return last === undefined ? card.openDate : addDays(last, 1);
}

/** What is wrong with the day a card was closed, or `null`. */
export function closeDayError(card: CardInstance, day: string, today: IsoDate): string | null {
  if (!isIsoDate(day)) return 'Enter the day it was closed.';
  if (day > today) return 'This day hasn’t come yet.';
  if (day < card.openDate) return 'This is before the day it was opened.';
  if (day < currentSince(card)) return 'This is before its last change of card.';
  return null;
}

export const closePatch = (day: IsoDate): Patch<CardInstance> => ({
  status: 'closed',
  closedOn: day,
});

export const REOPEN: Patch<CardInstance> = { status: 'open', closedOn: null };

/** What is wrong with the day the product changed, or `null`. It is the first day of the new one. */
export function changeDayError(card: CardInstance, day: string, today: IsoDate): string | null {
  if (!isIsoDate(day)) return 'Enter the day it changed.';
  if (day > today) return 'This day hasn’t come yet.';
  if (day <= currentSince(card)) {
    return card.previousTemplates?.length
      ? 'This isn’t after its last change.'
      : 'This isn’t after the day it was opened.';
  }
  return null;
}

/** The same account as another product from `day` on. */
export function changePatch(
  card: CardInstance,
  templateId: string,
  day: IsoDate,
): Patch<CardInstance> {
  return {
    templateId,
    previousTemplates: [
      ...(card.previousTemplates ?? []),
      { templateId: card.templateId, until: addDays(day, -1) },
    ],
  };
}

/** Takes back the last change of product. `null` when there was none. */
export function undoChangePatch(card: CardInstance): Patch<CardInstance> | null {
  const past = (card.previousTemplates ?? []).toSorted((a, b) => a.until.localeCompare(b.until));
  const last = past.pop();
  if (!last) return null;
  return { templateId: last.templateId, previousTemplates: past.length > 0 ? past : null };
}

export type LoggedData = {
  [K in 'vouchers' | 'offers' | 'enrollments']: Readonly<HouseholdData[K]>;
};

/** Whether anything at all was recorded against the card: a record of one with history is kept and closed. */
export function hasHistory(
  card: CardInstance,
  events: readonly LedgerEvent[],
  data: LoggedData,
): boolean {
  const spent = [...Object.values(card.spendByPeriod ?? {}), card.signupBonus?.spend].some(
    (counter) => counter !== undefined && (counter.cents !== 0 || counter.asOf !== undefined),
  );
  return (
    spent ||
    events.some((event) => event.cardInstanceId === card.id) ||
    [...data.vouchers, ...data.offers, ...data.enrollments].some(
      (item) => item.cardInstanceId === card.id,
    )
  );
}
