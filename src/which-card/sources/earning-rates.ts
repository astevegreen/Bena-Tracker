// What each card earns on the purchase. Points are compared only with the same points: a card is outranked by a
// better one in its own currency, never across currencies.
import type { CardInstance, CategoryId } from '../../shared/domain/index.ts';
import { carries, categoryName, earning, inText } from '../facts.ts';
import { capFact, counting, purchaseOf, ratesFor, type CardRate } from '../rates.ts';
import { defineWhichCardSource, type Suggestion, type WhichCardContext } from '../types.ts';

interface Earner {
  card: CardInstance;
  rate: CardRate;
  /** Rates of the card that the answer mentions besides: better ones with a condition, and used-up caps. */
  also: CardRate[];
}

/** The best rate per currency that counts on this card, with no condition attached. */
function earnersOn(card: CardInstance, context: WhichCardContext): Earner[] {
  const rates = ratesFor(card, purchaseOf(context));
  const best = new Map<string, CardRate>();
  for (const found of rates) {
    const rate = found.condition === undefined ? counting(found) : null;
    if (!rate) continue;
    const held = best.get(rate.currencyId);
    // On a tie, the rate that says more about the purchase.
    if (
      !held ||
      rate.multiplier > held.multiplier ||
      (rate.multiplier === held.multiplier && held.base)
    ) {
      best.set(rate.currencyId, rate);
    }
  }
  return [...best.values()].map((rate) => ({
    card,
    rate,
    also: rates.filter(
      (other) =>
        other.currencyId === rate.currencyId &&
        other.rateId !== rate.rateId &&
        other.multiplier > rate.multiplier &&
        (other.condition !== undefined || other.cap?.reached === true),
    ),
  }));
}

/**
 * Beaten in its own currency by a card that is as close to hand: a card nobody here carries doesn't push a carried
 * one out of sight.
 */
function isOutranked(earner: Earner, all: readonly Earner[], context: WhichCardContext): boolean {
  const carried = carries(earner.card, context.memberId);
  return all.some(
    (other) =>
      other.rate.currencyId === earner.rate.currencyId &&
      other.rate.multiplier > earner.rate.multiplier &&
      (!carried || carries(other.card, context.memberId)),
  );
}

function detailOf({ rate, also }: Earner, context: WhichCardContext): string {
  const parts = [
    rate.rotating ? `This quarter: ${rate.rotating.label}` : undefined,
    rate.cap ? capFact(rate.cap) : undefined,
    rate.note,
    ...also.map((other) => {
      const earns = earning(context.catalog, other.multiplier, other.currencyId);
      return other.condition ? `${earns} ${other.condition}` : other.cap && capFact(other.cap);
    }),
  ];
  return parts.filter(Boolean).join(' · ');
}

function suggestion(
  earner: Earner,
  outranked: boolean,
  context: WhichCardContext,
  categoryId: CategoryId,
): Suggestion {
  const { card, rate } = earner;
  const { catalog } = context;
  const category = rate.base ? 'everything else' : inText(categoryName(catalog, categoryId));
  const where = rate.merchant === undefined ? `on ${category}` : `at ${rate.merchant}`;
  const detail = detailOf(earner, context);
  return {
    key: `rate:${card.id}:${rate.currencyId}`,
    card,
    title: `${earning(catalog, rate.multiplier, rate.currencyId)} ${where}`,
    ...(detail === '' ? {} : { detail }),
    rateId: rate.rateId,
    currencyId: rate.currencyId,
    ...(outranked ? { outranked: true } : {}),
  };
}

export default defineWhichCardSource({
  id: 'earning-rates',
  order: 40,
  suggest: (context) => {
    const { categoryId } = purchaseOf(context);
    const earners = context.cards.flatMap((card) => earnersOn(card, context));
    const carried = ({ card }: Earner) => Number(carries(card, context.memberId));
    const currency = ({ rate }: Earner) =>
      context.catalog.currencies[rate.currencyId]?.name ?? rate.currencyId;
    return earners
      .toSorted(
        (a, b) =>
          carried(b) - carried(a) ||
          currency(a).localeCompare(currency(b)) ||
          b.rate.multiplier - a.rate.multiplier ||
          a.card.label.localeCompare(b.card.label),
      )
      .map((earner) =>
        suggestion(earner, isOutranked(earner, earners, context), context, categoryId),
      );
  },
});
