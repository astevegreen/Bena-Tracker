// The days a household's calendar shows. The same for every member: a member's preferences only pick among them.
import type { BenefitId, CardInstance, IsoDate, MemberId } from '../domain/index.ts';
import type { BenefitState } from '../ledger/states.ts';
import { addDays, addMonths } from '../periods/dates.ts';
import { periodOn } from '../periods/periods.ts';
import { firstNames, voucherName } from './names.ts';
import type { ReminderData, Reminders } from './reminders.ts';
import { type Turn, turnOf } from './turns.ts';

/**
 * A past day stays this long. A calendar shows only what the feed still has, so without it a reset would vanish on
 * its own day, and an app that refreshes once a week might never show it.
 */
export const PAST_DAYS_KEPT = 7;

export interface CalendarEvent {
  /** `card_year_reset`: of benefits that reset when the card renews, so its date is the renewal date. */
  kind: 'reset' | 'card_year_reset' | 'voucher' | 'renewal' | 'signup_deadline';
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
    .flatMap((state) => {
      const turn = turnOf(state);
      return turn ? [{ ...turn, state }] : [];
    });

const whose = ({ card, benefit, memberId }: BenefitState) =>
  JSON.stringify([card.id, benefit.id, memberId ?? null]);

/** The benefits that can have reset or ended since `from`. On most days few, and that saves most of a second pass. */
function turnedSince({ catalog, states, today }: Reminders, from: IsoDate): Set<BenefitId> {
  const turned = new Set<BenefitId>();
  // A rolling window that is over leaves a fresh one that opens today.
  for (const { benefit, period } of states) if (period.firstDay >= from) turned.add(benefit.id);
  for (const { benefits } of Object.values(catalog.cards)) {
    for (const { id, effectiveTo } of benefits) {
      if (effectiveTo !== undefined && effectiveTo >= from && effectiveTo < today) turned.add(id);
    }
  }
  return turned;
}

function turnsAround(reminders: Reminders, from: IsoDate): StateTurn[] {
  const { states, statesOn, today } = reminders;
  const byWhose = new Map(states.map((state) => [whose(state), state]));
  // What was ahead a week ago and isn't any more.
  const past = turnsIn(statesOn(from, turnedSince(reminders, from))).filter((turn) => {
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

/**
 * One event per card and day: on 1 January a single card can have a dozen resets. Those of the card's own year stay
 * apart, even on a shared day, because a member may not want that date in the feed.
 */
function resetEvents(
  turns: readonly StateTurn[],
  names: ReadonlyMap<MemberId, string>,
): CalendarEvent[] {
  const groups = new Map<
    string,
    { kind: CalendarEvent['kind']; turn: StateTurn; benefits: string[] }
  >();
  for (const turn of turns) {
    const { word, date, state } = turn;
    const kind =
      word === 'resets' && state.benefit.frequency === 'cardmember_year'
        ? 'card_year_reset'
        : 'reset';
    const uid = `${kind === 'reset' ? word : 'card-year'}-${state.card.id}-${date}`;
    const group = groups.get(uid) ?? { kind, turn, benefits: [] };
    groups.set(uid, group);
    const person = state.memberId === undefined ? undefined : names.get(state.memberId);
    group.benefits.push(withPerson(state.benefit.name, person));
  }
  return [...groups].map(([uid, { kind, turn, benefits }]) => {
    const { word, date, state } = turn;
    const { label } = state.card;
    const [only] = benefits;
    return benefits.length === 1
      ? { kind, uid, date, summary: `${label}: ${only} ${word}` }
      : {
          kind,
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
  // The renewal day can be a few weeks off the opening day, and the first renewal is a year after opening.
  const tooSoon = addMonths(card.openDate, 6);
  const events: CalendarEvent[] = [];
  for (let day = today, ahead = false; !ahead;) {
    const { key, firstDay, resetsOn } = periodOn('cardmember_year', day, card.renewalDate);
    if (firstDay >= from && firstDay > tooSoon) {
      const uid = `renewal-${card.id}-${key}`;
      events.push({ kind: 'renewal', uid, date: firstDay, summary: `${card.label} renews` });
      ahead = firstDay > today;
    }
    day = resetsOn ?? addMonths(day, 12);
  }
  return events;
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
