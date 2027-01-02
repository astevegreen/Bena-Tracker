// Credits with something left that this purchase would use.
import { benefitKey, formatDay } from '../../ledger-ui/index.ts';
import type { BenefitState } from '../../shared/ledger/states.ts';
import { formatMoney } from '../../ui/money-format.ts';
import { either } from '../facts.ts';
import { isWithin, namesMerchant } from '../matcher.ts';
import { defineWhichCardSource, type Suggestion, type WhichCardContext } from '../types.ts';

const OPEN: readonly BenefitState['status'][] = ['available', 'partial'];

function applies({ benefit }: BenefitState, { query, catalog }: WhichCardContext): boolean {
  return (
    (benefit.merchants ?? []).some((name) => namesMerchant(catalog, query.phrase, name)) ||
    (benefit.spendCategoryIds ?? []).some((id) =>
      query.categoryIds.some((category) => isWithin(catalog, category, id)),
    )
  );
}

/** When what is left goes away, or comes back. */
function until({ period }: BenefitState, today: string): string {
  if (period.resetsOn !== null) return `, resets ${formatDay(period.resetsOn, today)}`;
  return period.lastDay === null ? '' : `, use by ${formatDay(period.lastDay, today)}`;
}

function suggestion(state: BenefitState, today: string): Suggestion {
  const { benefit, card, remainingCents } = state;
  const what = remainingCents === null ? benefit.name : `${formatMoney(remainingCents)} credit`;
  const detail = [
    remainingCents === null ? undefined : benefit.name,
    benefit.merchants ? `at ${either(benefit.merchants)}` : undefined,
    benefit.enrollment?.required ? 'needs enrollment with the issuer' : undefined,
  ].filter(Boolean);
  return {
    // The same in the next period, so that a form open over midnight stays open.
    key: `credit:${benefitKey(state)}`,
    card,
    title: `${what}${until(state, today)}`,
    ...(detail.length > 0 ? { detail: detail.join(' · ') } : {}),
    ...(remainingCents === null ? {} : { valueCents: remainingCents }),
    benefit: state,
  };
}

export default defineWhichCardSource({
  id: 'open-credits',
  order: 10,
  suggest: (context) => {
    const open = new Set(context.cards.map((card) => card.id));
    return context.benefitStates
      .filter(
        (state) =>
          open.has(state.card.id) &&
          OPEN.includes(state.status) &&
          state.remainingCents !== 0 &&
          applies(state, context),
      )
      .map((state) => suggestion(state, context.today));
  },
});
