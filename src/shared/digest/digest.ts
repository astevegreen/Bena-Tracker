// The weekly message: what resets or expires soon. Facts only: no amounts, no urging.
import type { PushMessage } from '../api/push.ts';
import { firstNames, shortDay, voucherName } from '../calendar/names.ts';
import type { ReminderData, Reminders } from '../calendar/reminders.ts';
import { turnsOf } from '../calendar/turns.ts';
import type { Cents, IsoDate, MemberId, PushPreferences } from '../domain/index.ts';
import type { BenefitState } from '../ledger/states.ts';
import { addDays } from '../periods/dates.ts';

/** How far ahead it looks for something that can still be used. */
export const DIGEST_DAYS = 14;
/** How far ahead for what is used up and starts again: to the next message, so each reset is told once. */
const DAYS_TO_NEXT_DIGEST = 7;

/** An expanded phone notification shows about four lines: three benefits, and how many more there are. */
const MAX_NAMED = 3;
const MAX_LINE = 70;
const MAX_LABEL = 16;
const MAX_PERSON = 14;

interface Item {
  word: 'resets' | 'expires';
  /** The reset day, or the last day it can be used. */
  date: IsoDate;
  name: string;
  label?: string | undefined;
  /** Whose it is: for a benefit the card shares, the cardholder. */
  memberId?: MemberId | undefined;
  /** The reader owns it or carries its card. */
  own: boolean;
  leftCents: Cents;
}

/**
 * The message for one member, or `null` for none this week. It covers the whole household. Call it once a week: it
 * doesn't know when the last one went out.
 *
 * It names what can still be used and resets or expires within 14 days. When there is nothing like that, it names
 * the used-up benefits that start again before the next message. Of more than three, it names the soonest; on the
 * same day the reader's own come first, then the ones with the most left.
 */
export function weeklyDigest(
  { data, today, states }: Reminders,
  memberId: MemberId,
  preferences: PushPreferences,
): PushMessage | null {
  if (!preferences.weeklyDigest) return null;
  const until = addDays(today, DIGEST_DAYS);
  const ending = states.filter(
    ({ status, period: { lastDay } }) =>
      status !== 'locked' && lastDay !== null && lastDay <= until,
  );
  const usable = [
    ...ending.flatMap((state) => (canUse(state) ? endOf(state, memberId) : [])),
    ...voucherItems(data, memberId, today),
  ].filter((item) => item.date <= until);
  if (usable.length > 0) return message(usable, 'benefit', data);

  const startingAgain = ending
    .flatMap((state) => (isUsedUp(state) ? endOf(state, memberId) : []))
    .filter((item) => item.word === 'resets' && item.date <= addDays(today, DAYS_TO_NEXT_DIGEST));
  return startingAgain.length > 0 ? message(startingAgain, 'used benefit', data) : null;
}

const canUse = ({ remainingCents, claims }: BenefitState): boolean =>
  remainingCents === null ? claims.length === 0 : remainingCents > 0;

/** Not the same as nothing left: a month worth $0 was never used. */
const isUsedUp = (state: BenefitState): boolean => !canUse(state) && state.claims.length > 0;

/** When the current period is over, if it ever is. */
function endOf(state: BenefitState, reader: MemberId): Item[] {
  const { benefit, card, memberId, period, remainingCents } = state;
  const ends = turnsOf(state).find((turn) => turn.word === 'ends');
  const date = ends?.date ?? period.resetsOn;
  // A used-up benefit's next period may be worth $0, and then there is no turn at all.
  if (date === null || (!canUse(state) && turnsOf(state).length === 0)) return [];
  return [
    {
      word: ends ? 'expires' : 'resets',
      date,
      name: benefit.name,
      label: card.label,
      memberId: memberId ?? card.cardholderId,
      own:
        memberId === undefined
          ? card.cardholderId === reader || card.carriedBy.includes(reader)
          : memberId === reader,
      leftCents: remainingCents ?? 0,
    },
  ];
}

function voucherItems({ vouchers, cards }: ReminderData, reader: MemberId, today: IsoDate): Item[] {
  return vouchers
    .filter((voucher) => !voucher.redeemed && voucher.expiresOn >= today)
    .map((voucher) => ({
      word: 'expires',
      date: voucher.expiresOn,
      name: voucherName(voucher),
      label: cards.find((card) => card.id === voucher.cardInstanceId)?.label,
      memberId: voucher.memberId,
      own: voucher.memberId === undefined || voucher.memberId === reader,
      leftCents: voucher.valueCents ?? 0,
    }));
}

const byImportance = (a: Item, b: Item): number =>
  (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
  Number(b.own) - Number(a.own) ||
  b.leftCents - a.leftCents;

function message(items: readonly Item[], noun: string, data: ReminderData): PushMessage {
  const sorted = items.toSorted(byImportance);
  const named = sorted.slice(0, MAX_NAMED);
  const more = sorted.length - named.length;
  const names = data.members.length > 1 ? firstNames(data) : new Map<MemberId, string>();
  const until = sorted.at(-1)?.date ?? '';
  return {
    title: `${sorted.length} ${noun}${sorted.length === 1 ? '' : 's'} ${verbs(sorted)} by ${shortDay(until)}`,
    body: [
      ...named.map((item) => lineFor(item, names)),
      ...(more > 0 ? [`and ${more} more`] : []),
    ].join('\n'),
    // Today is the first tab.
    url: '/',
    tag: 'weekly-digest',
  };
}

function verbs(items: readonly Item[]): string {
  const words = (['resets', 'expires'] as const).filter((word) =>
    items.some((item) => item.word === word),
  );
  return words.map((word) => (items.length === 1 ? word : word.slice(0, -1))).join(' or ');
}

/** `Dining credit, AMEX 1 (Robin): resets Mar 1`. A long name is cut, so that the day is always there. */
function lineFor(item: Item, names: ReadonlyMap<MemberId, string>): string {
  const person = item.memberId === undefined ? undefined : names.get(item.memberId);
  const rest = [
    item.label === undefined ? '' : `, ${clip(item.label, MAX_LABEL)}`,
    person === undefined ? '' : ` (${clip(person, MAX_PERSON)})`,
    `: ${item.word} ${shortDay(item.date)}`,
  ].join('');
  return clip(item.name, MAX_LINE - [...rest].length) + rest;
}

function clip(text: string, length: number): string {
  const characters = [...text];
  if (characters.length <= length) return text;
  return `${characters
    .slice(0, length - 1)
    .join('')
    .trimEnd()}…`;
}
