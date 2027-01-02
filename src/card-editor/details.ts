// A card's own details as a form holds them, and how what was typed becomes a new card or an edit. The form keeps
// only what this person changed, over the card as it is now: a field nobody touched follows another member's change,
// and saving never writes it back.
import type {
  CardInstance,
  CardInstanceId,
  IsoDate,
  Member,
  MemberId,
  Patch,
} from '../shared/domain/index.ts';
import { addYears, isIsoDate } from '../shared/periods/dates.ts';

export interface Details {
  templateId: string;
  label: string;
  cardholderId: MemberId;
  carriedBy: MemberId[];
  /** Who besides the cardholder gets a per-person benefit. */
  others: MemberId[];
  isAuthorizedUser: boolean;
  openDate: string;
  renewalDate: string;
  /** `''`: as the household's setting says. */
  feeWaived: '' | 'yes' | 'no';
  notes: string;
}

export type Edits = Partial<Details>;
export type DetailsErrors = Partial<Record<keyof Details, string>>;

export const LABEL_MAX = 40;

export function detailsOfCard(card: CardInstance): Details {
  return {
    templateId: card.templateId,
    label: card.label,
    cardholderId: card.cardholderId,
    carriedBy: card.carriedBy,
    others: (card.perCardholderMemberIds ?? []).filter((id) => id !== card.cardholderId),
    isAuthorizedUser: card.isAuthorizedUser,
    openDate: card.openDate,
    renewalDate: card.renewalDate,
    feeWaived: card.feeWaived === undefined ? '' : card.feeWaived ? 'yes' : 'no',
    notes: card.notes ?? '',
  };
}

/** What the form shows. */
export function merged(base: Details, edits: Edits): Details {
  const draft = { ...base, ...edits };
  return { ...draft, others: draft.others.filter((id) => id !== draft.cardholderId) };
}

/** A year on; four for 29 February, so the stored day keeps it. */
function firstRenewal(openDate: string): string {
  if (!isIsoDate(openDate)) return '';
  return addYears(openDate, openDate.endsWith('-02-29') ? 4 : 1);
}

/** A new card's form: whoever holds it carries it, and it renews a year after it opened, until someone says else. */
export function newDetails(members: readonly Member[], today: IsoDate, edits: Edits): Details {
  const cardholderId = edits.cardholderId ?? members[0]?.id ?? '';
  const openDate = edits.openDate ?? today;
  return merged(
    {
      templateId: '',
      label: '',
      cardholderId,
      carriedBy: [cardholderId],
      others: [],
      isAuthorizedUser: false,
      openDate,
      renewalDate: firstRenewal(openDate),
      feeWaived: '',
      notes: '',
    },
    edits,
  );
}

const NUMBER_IN_LABEL = /\d{4,}/;
/** As long as a card number, however it is spaced. */
const NUMBER_IN_TEXT = /(?:\d[ .-]?){13,}/;

/** Whether `text` could be a card's number, or the end of one. */
export const holdsCardDigits = (label: string): boolean =>
  NUMBER_IN_LABEL.test(label.replaceAll(/[\s.–-]/g, ''));

export const holdsCardNumber = (text: string): boolean => NUMBER_IN_TEXT.test(text);

export const NO_DIGITS = 'Never use digits from the card’s number. A short name such as CHASE 1.';
export const NO_NUMBERS = 'Leave out card and account numbers.';

/** `card`: the one being edited, for the dates that its history already fixes. */
export function checkDetails(draft: Details, today: IsoDate, card?: CardInstance): DetailsErrors {
  const errors: DetailsErrors = {};
  const label = draft.label.trim();
  if (!draft.templateId) errors.templateId = 'Choose the card.';
  if (!label) errors.label = 'Enter a short name.';
  else if (label.length > LABEL_MAX) errors.label = `Keep it to ${LABEL_MAX} characters.`;
  else if (holdsCardDigits(label)) errors.label = NO_DIGITS;
  if (!draft.cardholderId) errors.cardholderId = 'Choose whose account it is.';

  const firstChange = card?.previousTemplates?.map((past) => past.until).toSorted()[0];
  if (!isIsoDate(draft.openDate)) errors.openDate = 'Enter the day it was opened.';
  else if (draft.openDate > today) errors.openDate = 'This day hasn’t come yet.';
  else if (card?.closedOn !== undefined && draft.openDate > card.closedOn) {
    errors.openDate = 'This is after the day it was closed.';
  } else if (firstChange !== undefined && draft.openDate > firstChange) {
    errors.openDate = 'This is after its first change of card.';
  }

  if (!isIsoDate(draft.renewalDate)) errors.renewalDate = 'Enter a renewal date.';
  else if (isIsoDate(draft.openDate) && draft.renewalDate < draft.openDate) {
    errors.renewalDate = 'This is before the day it was opened.';
  }
  if (holdsCardNumber(draft.notes)) errors.notes = NO_NUMBERS;
  return errors;
}

const perPerson = (cardholderId: MemberId, others: readonly MemberId[]) =>
  others.length === 0 ? null : [cardholderId, ...others];

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** A checked form as a new card. */
export function newCard(id: CardInstanceId, draft: Details): CardInstance {
  const others = perPerson(draft.cardholderId, draft.others);
  const notes = draft.notes.trim();
  return {
    id,
    templateId: draft.templateId,
    label: draft.label.trim(),
    cardholderId: draft.cardholderId,
    carriedBy: draft.carriedBy,
    ...(others ? { perCardholderMemberIds: others } : {}),
    isAuthorizedUser: draft.isAuthorizedUser,
    openDate: draft.openDate,
    renewalDate: draft.renewalDate,
    ...(draft.feeWaived ? { feeWaived: draft.feeWaived === 'yes' } : {}),
    status: 'open',
    ...(notes ? { notes } : {}),
  };
}

/**
 * Only what differs from the card as it is now, in the fields that were edited. The product isn't here: it changes
 * with its day, which keeps the history.
 */
export function detailsPatch(card: CardInstance, edits: Edits): Patch<CardInstance> {
  const now = detailsOfCard(card);
  const next = merged(now, edits);
  const patch: Patch<CardInstance> = {};
  if (next.label.trim() !== now.label) patch.label = next.label.trim();
  if (next.cardholderId !== now.cardholderId) patch.cardholderId = next.cardholderId;
  if (!sameList(next.carriedBy, now.carriedBy)) patch.carriedBy = next.carriedBy;
  const othersChanged = !sameList(next.others, now.others);
  // A list that names people keeps naming the holder, so it follows a new one.
  const holderChanged =
    next.cardholderId !== now.cardholderId && card.perCardholderMemberIds !== undefined;
  if (othersChanged || holderChanged) {
    patch.perCardholderMemberIds = perPerson(next.cardholderId, next.others);
  }
  if (next.isAuthorizedUser !== now.isAuthorizedUser) {
    patch.isAuthorizedUser = next.isAuthorizedUser;
  }
  if (next.openDate !== now.openDate) patch.openDate = next.openDate;
  if (next.renewalDate !== now.renewalDate) patch.renewalDate = next.renewalDate;
  if (next.feeWaived !== now.feeWaived) {
    patch.feeWaived = next.feeWaived ? next.feeWaived === 'yes' : null;
  }
  if (next.notes.trim() !== now.notes) patch.notes = next.notes.trim() || null;
  return patch;
}
