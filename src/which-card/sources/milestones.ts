// Spending that counts toward something: an open sign-up bonus, or a benefit that unlocks at a spend total. Any
// purchase counts, so what was typed doesn't matter.
import { formatDay } from '../../ledger-ui/index.ts';
import type { CardInstance, IsoDate, SpendCounter } from '../../shared/domain/index.ts';
import type { BenefitState } from '../../shared/ledger/states.ts';
import { periodOn } from '../../shared/periods/periods.ts';
import { formatMoney } from '../../ui/money-format.ts';
import { defineWhichCardSource, type Suggestion } from '../types.ts';

const asOf = (counter: SpendCounter | undefined, today: IsoDate) =>
  counter?.asOf === undefined ? 'logged so far' : `as of ${formatDay(counter.asOf, today)}`;

function bonus(card: CardInstance, today: IsoDate): Suggestion[] {
  const open = card.signupBonus;
  if (!open || open.completed || today > open.deadline) return [];
  const { targetCents, spend, deadline, reward } = open;
  if (spend.cents >= targetCents) return [];
  const progress = `${formatMoney(spend.cents)} of ${formatMoney(targetCents)} ${asOf(spend, today)}`;
  return [
    {
      key: `bonus:${card.id}`,
      card,
      title: `Sign-up bonus: ${formatMoney(targetCents - spend.cents)} to go by ${formatDay(deadline, today)}`,
      detail: [progress, reward].filter(Boolean).join(' · '),
    },
  ];
}

function unlock(state: BenefitState, today: IsoDate): Suggestion | null {
  const { benefit, card } = state;
  if (state.status !== 'locked' || !state.unlock || !benefit.unlock) return null;
  const { neededCents, spentCents } = state.unlock;
  const calendar = benefit.unlock.period === 'calendar_year';
  const period = periodOn(calendar ? 'annual' : 'cardmember_year', today, card.renewalDate);
  const progress = `${formatMoney(spentCents)} of ${formatMoney(neededCents)} ${asOf(card.spendByPeriod?.[period.key], today)}`;
  const by = period.lastDay === null ? '' : ` by ${formatDay(period.lastDay, today)}`;
  return {
    key: `unlock:${card.id}:${benefit.id}`,
    card,
    title: `${formatMoney(neededCents - spentCents)} to go${by} to unlock ${benefit.name}`,
    detail: progress,
  };
}

export default defineWhichCardSource({
  id: 'milestones',
  order: 30,
  suggest: ({ today, cards, benefitStates }) => {
    const bonuses = cards
      .filter((card) => card.signupBonus)
      .toSorted((a, b) =>
        (a.signupBonus?.deadline ?? '').localeCompare(b.signupBonus?.deadline ?? ''),
      )
      .flatMap((card) => bonus(card, today));
    const open = new Set(cards.map((card) => card.id));
    // A per-person benefit has a state for each holder, and one threshold.
    const unlocks = new Map(
      benefitStates
        .filter((state) => open.has(state.card.id))
        .flatMap((state) => {
          const found = unlock(state, today);
          return found ? [[found.key, found] as const] : [];
        }),
    );
    return [...bonuses, ...unlocks.values()];
  },
});
