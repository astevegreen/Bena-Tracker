// The days a household's calendar shows. The same for every member: a member's preferences only pick among them.
import type { CardInstance, IsoDate, MemberId } from '../domain/index.ts';
import type { BenefitState } from '../ledger/states.ts';
import { addDays } from '../periods/dates.ts';
import { periodOn } from '../periods/periods.ts';
import { firstNames, voucherName } from './names.ts';
import type { ReminderData, Reminders } from './reminders.ts';
import { type Turn, turnsOf } from './turns.ts';

/**
 * A past day stays this long. A calendar shows only what the feed still has, so without it a reset would vanish on
 * its own day, and an app that refreshes once a week might never show it.
 */
export const PAST_DAYS_KEPT = 7;

export interface CalendarEvent {
  kind: 'reset' | 'voucher' | 'renewal' | 'signup_deadline';
  /** The same in every build, so a calendar updates the event it has. */
  uid: string;
  /** One whole day in the household's timezone. */
  date: IsoDate;
  summary: string;
  /** More lines, for an event that stands for several benefits. */
  details?: string[];
}

/**
 * The next date of everything, however far away, and those of the past week. Not the ones after the next: a monthly
 * credit's next reset is known four weeks ahead, longer than any calendar app waits to refresh, and a year of them
 * would bury the dates that matter.
 */
export function calendarEvents(reminders: Reminders): CalendarEvent[] {
  const { data, today } = reminders;
  const from = addDays(today, -PAST_DAYS_KEPT);
  const names = firstNames(data);
  const cards = data.cards.filter((card) => card.status === 'open');
  const events = [
    ...resetEvents(turnsAround(reminders, from), names),
    ...voucherEvents(data, names, from),
    ...cards.flatMap((card) => [
      ...renewalEvents(card, today, from),
      ...deadlineEvents(card, from),
    ]),
  ];
  return events.sort((a, b) => compare(a.date, b.date) || compare(a.uid, b.uid));
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const withPerson = (text: string, person: string | undefined) =>
  person === undefined ? text : `${text} (${person})`;

interface StateTurn extends Turn {
  state: BenefitState;
}

/** A locked benefit has nothing to reset. What is used so far makes no difference, so the feed doesn't tell it. */
const turnsIn = (states: readonly BenefitState[]): StateTurn[] =>
  states
    .filter((state) => state.status !== 'locked')
    .flatMap((state) => turnsOf(state).map((turn) => ({ ...turn, state })));

const whose = ({ card, benefit, memberId }: BenefitState) =>
  JSON.stringify([card.id, benefit.id, memberId ?? null]);

function turnsAround({ states, statesOn, today }: Reminders, from: IsoDate): StateTurn[] {
  const byWhose = new Map(states.map((state) => [whose(state), state]));
  // What was ahead a week ago and isn't any more.
  const past = turnsIn(statesOn(from)).filter((turn) => {
    const { word, date, state } = turn;
    if (date < state.card.openDate) return false;
    if (word === 'ends') return date < today;
    const now = byWhose.get(whose(state));
    if (!now || date > today || date === state.card.openDate) return false;
    // A claim in the past week can have moved a rolling reset, so that it didn't happen.
    return now.benefit.frequency !== 'multi_year' || now.period.firstDay >= date;
  });
  return [...past, ...turnsIn(states)];
}

/** One event per card and day: on 1 January a single card can have a dozen resets. */
function resetEvents(
  turns: readonly StateTurn[],
  names: ReadonlyMap<MemberId, string>,
): CalendarEvent[] {
  const groups = new Map<string, { turn: StateTurn; benefits: string[] }>();
  for (const turn of turns) {
    const { word, date, state } = turn;
    const uid = `${word}-${state.card.id}-${date}`;
    const group = groups.get(uid) ?? { turn, benefits: [] };
    groups.set(uid, group);
    const person = state.memberId === undefined ? undefined : names.get(state.memberId);
    group.benefits.push(withPerson(state.benefit.name, person));
  }
  return [...groups].map(([uid, { turn, benefits }]) => {
    const { word, date, state } = turn;
    const { label } = state.card;
    const [only] = benefits;
    return benefits.length === 1
      ? { kind: 'reset', uid, date, summary: `${label}: ${only} ${word}` }
      : {
          kind: 'reset',
          uid,
          date,
          summary: `${label}: ${benefits.length} benefits ${word === 'resets' ? 'reset' : 'end'}`,
          details: benefits,
        };
  });
}

function voucherEvents(
  { vouchers, cards }: ReminderData,
  names: ReadonlyMap<MemberId, string>,
  from: IsoDate,
): CalendarEvent[] {
  return vouchers
    .filter((voucher) => !voucher.redeemed && voucher.expiresOn >= from)
    .map((voucher) => {
      const label = cards.find((card) => card.id === voucher.cardInstanceId)?.label;
      const person = voucher.memberId === undefined ? undefined : names.get(voucher.memberId);
      const name = withPerson(voucherName(voucher), person);
      return {
        kind: 'voucher',
        uid: `voucher-${voucher.id}`,
        date: voucher.expiresOn,
        summary: `${label === undefined ? '' : `${label}: `}${name} expires`,
      };
    });
}

function renewalEvents(card: CardInstance, today: IsoDate, from: IsoDate): CalendarEvent[] {
  const { key, firstDay, resetsOn } = periodOn('cardmember_year', today, card.renewalDate);
  const next = periodOn('cardmember_year', resetsOn ?? today, card.renewalDate);
  return [
    { key, date: firstDay },
    { key: next.key, date: next.firstDay },
  ]
    .filter(({ date }) => date >= from && date > card.openDate)
    .map(({ key: year, date }) => ({
      kind: 'renewal',
      uid: `renewal-${card.id}-${year}`,
      date,
      summary: `${card.label} renews`,
    }));
}

function deadlineEvents({ id, label, signupBonus }: CardInstance, from: IsoDate): CalendarEvent[] {
  if (!signupBonus || signupBonus.completed || signupBonus.deadline < from) return [];
  return [
    {
      kind: 'signup_deadline',
      uid: `signup-${id}`,
      date: signupBonus.deadline,
      summary: `${label}: sign-up bonus deadline`,
    },
  ];
}
