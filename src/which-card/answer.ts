// Every source's reasons for one purchase, in order.
import type { CardInstance } from '../shared/domain/index.ts';
import { carries } from './facts.ts';
import { whichCardSources } from './registry.ts';
import type { Suggestion, WhichCardContext, WhichCardSource } from './types.ts';

/**
 * By source, and within one: the member's carried cards first, then the larger dollar value, then the source's own
 * order. A source that fails is left out, so one fault doesn't take the answer away.
 */
export function answer(
  context: WhichCardContext,
  sources: readonly WhichCardSource[] = whichCardSources,
): Suggestion[] {
  const open: CardInstance[] = context.cards.filter((card) => card.status === 'open');
  const purchase = { ...context, cards: open };
  const carried = ({ card }: Suggestion) => Number(carries(card, context.memberId));
  return sources.flatMap((source) => {
    try {
      return source
        .suggest(purchase)
        .toSorted((a, b) => carried(b) - carried(a) || (b.valueCents ?? 0) - (a.valueCents ?? 0));
    } catch (error) {
      console.error(`Which-card source ${source.id} failed`, error);
      return [];
    }
  });
}
