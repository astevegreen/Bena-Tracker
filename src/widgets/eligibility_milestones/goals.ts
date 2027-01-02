// Spending that counts toward something: a sign-up bonus still open, or a benefit that unlocks at a spend total.
// The figures and their dates are the ones the "which card?" answer shows.
import type { CardInstance, Cents, IsoDate, SpendCounterRef } from '../../shared/domain/index.ts';
import { readCounter } from '../../shared/ledger/spend.ts';
import type { BenefitState } from '../../shared/ledger/states.ts';
import { periodOn } from '../../shared/periods/periods.ts';

export interface SpendGoal {
  key: string;
  card: CardInstance;
  kind: 'bonus' | 'unlock';
  /** What the spending earns or unlocks. */
  name: string;
  /** The counter behind it, which a statement sets. */
  counter: SpendCounterRef;
  spentCents: Cents;
  targetCents: Cents;
  /** The statement day the figure is from. Absent: only purchases logged so far. */
  asOf?: IsoDate;
  /** The last day a purchase counts. */
  deadline: IsoDate;
  /** The first day a statement can be from: what it says is about this counter only from then. */
  countsFrom: IsoDate;
}

const byDeadline = (a: SpendGoal, b: SpendGoal) =>
  a.deadline.localeCompare(b.deadline) || a.card.label.localeCompare(b.card.label);

/** Sign-up bonuses of open cards that are not marked earned and whose deadline hasn't passed. */
export function bonusGoals(cards: readonly CardInstance[], today: IsoDate): SpendGoal[] {
  return cards
    .flatMap((card): SpendGoal[] => {
      const bonus = card.signupBonus;
      if (card.status !== 'open' || !bonus || bonus.completed || today > bonus.deadline) return [];
      const { spend, targetCents, deadline, reward } = bonus;
      return [
        {
          key: `bonus:${card.id}`,
          card,
          kind: 'bonus',
          name: reward ?? 'Sign-up bonus',
          counter: { kind: 'signup_bonus' },
          spentCents: spend.cents,
          targetCents,
          ...(spend.asOf === undefined ? {} : { asOf: spend.asOf }),
          deadline,
          countsFrom: card.openDate,
        },
      ];
    })
    .toSorted(byDeadline);
}

/** Spend-unlocked benefits, met or not. A benefit each person has their own of has one threshold. */
export function unlockGoals(states: readonly BenefitState[], today: IsoDate): SpendGoal[] {
  const goals = new Map<string, SpendGoal>();
  for (const { card, benefit, unlock } of states) {
    if (!unlock || !benefit.unlock) continue;
    const calendar = benefit.unlock.period === 'calendar_year';
    const period = periodOn(calendar ? 'annual' : 'cardmember_year', today, card.renewalDate);
    const counter: SpendCounterRef = { kind: 'period', periodKey: period.key };
    const asOf = readCounter(card, counter)?.asOf;
    const key = `unlock:${card.id}:${benefit.id}`;
    goals.set(key, {
      key,
      card,
      kind: 'unlock',
      name: benefit.name,
      counter,
      spentCents: unlock.spentCents,
      targetCents: unlock.neededCents,
      ...(asOf === undefined ? {} : { asOf }),
      // A calendar or cardmember year always ends.
      deadline: period.lastDay ?? today,
      countsFrom: period.firstDay,
    });
  }
  return [...goals.values()].toSorted(byDeadline);
}
