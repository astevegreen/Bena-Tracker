// How offers are sorted into piles, and how the form's text becomes an offer or an edit.
import type {
  CardInstance,
  CategoryId,
  Cents,
  IsoDate,
  Patch,
  TargetedOffer,
} from '../../shared/domain/index.ts';
import { isIsoDate } from '../../shared/periods/dates.ts';
import { formatMoney, parseMoney } from '../../ui/index.ts';

const DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** `2030-03-15` as `Mar 15, 2030`. The day is already the household's, so no zone moves it. */
export const formatDay = (date: IsoDate): string => DAY.format(new Date(`${date}T00:00:00Z`));

export const rewardText = ({ rewardCents, minSpendCents }: TargetedOffer): string =>
  `${formatMoney(rewardCents)} back on ${
    minSpendCents > 0 ? `${formatMoney(minSpendCents)} or more` : 'any amount'
  }`;

export interface Piles {
  /** Still usable, soonest last day first. */
  active: TargetedOffer[];
  /** The latest last day first. */
  redeemed: TargetedOffer[];
  /** Past their last day and never redeemed, the latest last day first. */
  expired: TargetedOffer[];
}

const byEnd = (a: TargetedOffer, b: TargetedOffer) =>
  a.expiresOn.localeCompare(b.expiresOn) ||
  a.merchant.localeCompare(b.merchant) ||
  a.id.localeCompare(b.id);

export function sortIntoPiles(offers: readonly TargetedOffer[], today: IsoDate): Piles {
  const sorted = offers.toSorted(byEnd);
  const added = sorted.filter((offer) => offer.status === 'added');
  return {
    active: added.filter((offer) => offer.expiresOn >= today),
    redeemed: sorted.filter((offer) => offer.status === 'redeemed').toReversed(),
    expired: added.filter((offer) => offer.expiresOn < today).toReversed(),
  };
}

/** The form's fields. `''` for nothing typed or picked. */
export interface Draft {
  merchant: string;
  minSpend: string;
  reward: string;
  expiresOn: string;
  cardInstanceId: string;
  categoryIds: CategoryId[];
  notes: string;
}

export type DraftErrors = Partial<Record<keyof Draft, string>>;

const dollars = (cents: Cents) => String(cents / 100);

/** For a new offer, the card is filled in when there is only one to pick. */
export function draftOf(offer: TargetedOffer | undefined, cards: readonly CardInstance[]): Draft {
  const open = cards.filter((card) => card.status === 'open');
  const only = open.length === 1 ? open[0]?.id : undefined;
  return {
    merchant: offer?.merchant ?? '',
    minSpend: offer?.minSpendCents ? dollars(offer.minSpendCents) : '',
    reward: offer ? dollars(offer.rewardCents) : '',
    expiresOn: offer?.expiresOn ?? '',
    cardInstanceId: offer ? offer.cardInstanceId : (only ?? ''),
    categoryIds: offer?.categoryIds ?? [],
    notes: offer?.notes ?? '',
  };
}

// What `docs/firestore-layout.md` ("Limits") lets the store take.
const MAX_MERCHANT = 200;
const MAX_NOTES = 4_000;
const MAX_CENTS = 1_000_000_000;
const MAX_CATEGORIES = 50;

const tooLong = (most: number) =>
  `Keep this to ${most.toLocaleString('en-US')} characters or fewer.`;
const TOO_MUCH = `Enter ${formatMoney(MAX_CENTS)} or less.`;

/** `notBefore`: today for a new offer. An existing one may be corrected to any day. */
export function checkDraft(draft: Draft, notBefore?: IsoDate): DraftErrors {
  const errors: DraftErrors = {};
  const merchant = draft.merchant.trim();
  if (!merchant) errors.merchant = 'Enter the merchant.';
  else if (merchant.length > MAX_MERCHANT) errors.merchant = tooLong(MAX_MERCHANT);

  if (draft.minSpend.trim()) {
    const cents = parseMoney(draft.minSpend);
    if (cents === null) {
      errors.minSpend = 'Enter an amount such as 50, or leave it empty for any amount.';
    } else if (cents > MAX_CENTS) errors.minSpend = TOO_MUCH;
  }

  const reward = parseMoney(draft.reward);
  if (!reward) errors.reward = 'Enter the reward, such as 10.';
  else if (reward > MAX_CENTS) errors.reward = TOO_MUCH;

  if (!isIsoDate(draft.expiresOn)) errors.expiresOn = 'Enter the last day it can be used.';
  else if (notBefore && draft.expiresOn < notBefore) errors.expiresOn = 'This day has passed.';

  if (!draft.cardInstanceId) errors.cardInstanceId = 'Pick the card the offer is on.';
  if (draft.categoryIds.length > MAX_CATEGORIES) {
    errors.categoryIds = `Pick ${MAX_CATEGORIES} categories or fewer.`;
  }
  if (draft.notes.trim().length > MAX_NOTES) errors.notes = tooLong(MAX_NOTES);
  return errors;
}

type Details = Omit<TargetedOffer, 'id' | 'status' | 'redeemedOn'>;

/** A checked draft as an offer's fields. An empty optional field is left out. */
export function detailsOf(draft: Draft): Details {
  const notes = draft.notes.trim();
  return {
    cardInstanceId: draft.cardInstanceId,
    merchant: draft.merchant.trim(),
    minSpendCents: parseMoney(draft.minSpend) ?? 0,
    rewardCents: parseMoney(draft.reward) ?? 0,
    expiresOn: draft.expiresOn,
    ...(draft.categoryIds.length > 0 ? { categoryIds: draft.categoryIds } : {}),
    ...(notes ? { notes } : {}),
  };
}

// Categories are a set: switching one off and on again is no change.
const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((item) => b.includes(item))
    : a === b;

/**
 * Only what this edit changed, so that someone else's change to another field survives it. `null` clears a field.
 * `opened` is the form as it was when it opened.
 */
export function patchOf(opened: Draft, draft: Draft): Patch<TargetedOffer> {
  const before: Partial<Details> = detailsOf(opened);
  const after: Partial<Details> = detailsOf(draft);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Details>;
  return Object.fromEntries(
    [...keys]
      .filter((key) => !same(before[key], after[key]))
      .map((key) => [key, after[key] ?? null]),
  );
}
