// The names that leave the household, in the calendar feed and the weekly message. Never a note, a link, an amount or
// a voucher's own description, which is free text.
import type { IsoDate, MemberId, Voucher } from '../domain/index.ts';
import type { ReminderData } from './reminders.ts';

const VOUCHER_KINDS: Record<Voucher['kind'], string> = {
  free_night: 'free night',
  companion: 'companion pass',
  travel_credit: 'travel credit',
  other: 'voucher',
};

/** `Example Hotels free night`. */
export const voucherName = ({ program, kind }: Voucher): string =>
  `${program} ${VOUCHER_KINDS[kind]}`;

export function firstNames({ members }: Pick<ReminderData, 'members'>): Map<MemberId, string> {
  return new Map(members.map((member) => [member.id, member.name]));
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** `Mar 1`. By hand: making an `Intl` formatter takes a good part of the Worker's time limit. */
export const shortDay = (date: IsoDate): string =>
  `${MONTHS[Number(date.slice(5, 7)) - 1] ?? ''} ${Number(date.slice(8))}`;
