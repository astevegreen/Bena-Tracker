// How vouchers are ordered and sorted into piles, and how the form's text becomes a voucher or an edit.
import type { IsoDate, Patch, Voucher } from '../../shared/domain/index.ts';
import { isIsoDate } from '../../shared/periods/dates.ts';
import { parseMoney } from '../../ui/index.ts';

export const KINDS: Record<Voucher['kind'], string> = {
  free_night: 'Free night',
  companion: 'Companion ticket',
  travel_credit: 'Travel credit',
  other: 'Other',
};

const DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** `2030-03-15` as `Mar 15, 2030`. The day is already the household's, so no zone moves it. */
export const formatDay = (date: IsoDate): string => DAY.format(new Date(`${date}T00:00:00Z`));

export interface Piles {
  /** Soonest last day first. */
  active: Voucher[];
  /** Redeemed or past their last day, the latest last day first. */
  done: Voucher[];
}

const byExpiry = (a: Voucher, b: Voucher) =>
  a.expiresOn.localeCompare(b.expiresOn) || a.description.localeCompare(b.description);

export function sortIntoPiles(vouchers: readonly Voucher[], today: IsoDate): Piles {
  const isActive = (voucher: Voucher) => !voucher.redeemed && voucher.expiresOn >= today;
  return {
    active: vouchers.filter(isActive).toSorted(byExpiry),
    done: vouchers
      .filter((voucher) => !isActive(voucher))
      .toSorted(byExpiry)
      .toReversed(),
  };
}

/** The form's fields as typed. `''` for nothing picked. */
export interface Draft {
  kind: Voucher['kind'];
  program: string;
  description: string;
  value: string;
  issuedOn: string;
  expiresOn: string;
  memberId: string;
  cardInstanceId: string;
  notes: string;
}

export type DraftErrors = Partial<Record<keyof Draft, string>>;

export function draftOf(voucher: Voucher | undefined, today: IsoDate): Draft {
  return {
    kind: voucher?.kind ?? 'free_night',
    program: voucher?.program ?? '',
    description: voucher?.description ?? '',
    value: voucher?.valueCents === undefined ? '' : String(voucher.valueCents / 100),
    issuedOn: voucher?.issuedOn ?? today,
    expiresOn: voucher?.expiresOn ?? '',
    memberId: voucher?.memberId ?? '',
    cardInstanceId: voucher?.cardInstanceId ?? '',
    notes: voucher?.notes ?? '',
  };
}

export function checkDraft(draft: Draft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.program.trim()) errors.program = 'Enter who issued it.';
  if (!draft.description.trim()) errors.description = 'Enter what it is.';
  if (draft.value.trim() && parseMoney(draft.value) === null) {
    errors.value = 'Enter an amount such as 150 or 99.50, or leave it empty.';
  }
  if (!isIsoDate(draft.issuedOn)) errors.issuedOn = 'Enter the day it was issued.';
  if (!isIsoDate(draft.expiresOn)) errors.expiresOn = 'Enter the last day it can be used.';
  else if (isIsoDate(draft.issuedOn) && draft.expiresOn < draft.issuedOn) {
    errors.expiresOn = 'This is before the day it was issued.';
  }
  return errors;
}

type Details = Omit<Voucher, 'id' | 'redeemed' | 'redeemedOn'>;

/** A checked draft as a voucher's fields. An empty optional field is left out, and so is a value of 0. */
export function detailsOf(draft: Draft): Details {
  const valueCents = parseMoney(draft.value);
  const notes = draft.notes.trim();
  return {
    kind: draft.kind,
    program: draft.program.trim(),
    description: draft.description.trim(),
    issuedOn: draft.issuedOn,
    expiresOn: draft.expiresOn,
    ...(valueCents ? { valueCents } : {}),
    ...(draft.memberId ? { memberId: draft.memberId } : {}),
    ...(draft.cardInstanceId ? { cardInstanceId: draft.cardInstanceId } : {}),
    ...(notes ? { notes } : {}),
  };
}

/**
 * Only what this edit changed, so that someone else's change to another field survives it. `null` clears a field.
 * `opened` is the form as it was when it opened.
 */
export function patchOf(opened: Draft, draft: Draft): Patch<Voucher> {
  const before: Partial<Details> = detailsOf(opened);
  const after: Partial<Details> = detailsOf(draft);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Details>;
  return Object.fromEntries(
    [...keys].filter((key) => before[key] !== after[key]).map((key) => [key, after[key] ?? null]),
  );
}
