// What one purchase on one card can be logged as, and which card a phone's name for it means.
import { benefitKey, canLog, resetText } from '../../ledger-ui/index.ts';
import type {
  CardInstance,
  CardInstanceId,
  Catalog,
  IsoDate,
  MemberId,
} from '../../shared/domain/index.ts';
import type { BenefitState } from '../../shared/ledger/states.ts';
import { formatMoney } from '../../ui/money-format.ts';
import { answer } from '../../which-card/answer.ts';
import { templateOf } from '../../which-card/rates.ts';
import type { Suggestion, WhichCardContext } from '../../which-card/types.ts';

/** Words that any card's name can have. */
const EMPTY_WORDS = new Set(['card', 'the', 'credit', 'visa', 'mastercard', 'amex']);

const wordsOf = (name: string): string[] =>
  name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '' && !EMPTY_WORDS.has(word));

/** The one card, else the one the member carries. */
function only(cards: readonly CardInstance[], memberId: MemberId): CardInstanceId | undefined {
  const carried = cards.filter((card) => card.carriedBy.includes(memberId));
  if (cards.length === 1) return cards[0]?.id;
  return carried.length === 1 ? carried[0]?.id : undefined;
}

/** The open card that `hint` names, by the member's own label first, then by the product's name. */
export function matchCard(
  hint: string | undefined,
  cards: readonly CardInstance[],
  catalog: Catalog,
  day: IsoDate,
  memberId: MemberId,
): CardInstanceId | undefined {
  const wanted = wordsOf(hint ?? '');
  if (wanted.length === 0) return undefined;
  const same = (words: string[]) => words.length > 0 && words.join(' ') === wanted.join(' ');
  const labelled = cards.filter((card) => same(wordsOf(card.label)));
  if (labelled.length > 0) return only(labelled, memberId);
  const productOf = (card: CardInstance) => wordsOf(templateOf(card, catalog, day)?.name ?? '');
  // A whole product name beats one that is only part of the hint, or holds it.
  const exact = cards.filter((card) => same(productOf(card)));
  if (exact.length > 0) return only(exact, memberId);
  const named = cards.filter((card) => {
    const product = productOf(card);
    const known = new Set([...wordsOf(card.label), ...product]);
    return (
      wanted.every((word) => known.has(word)) ||
      (product.length > 0 && product.every((word) => wanted.includes(word)))
    );
  });
  return only(named, memberId);
}

function creditOption(state: BenefitState): Suggestion {
  const { benefit, card, remainingCents } = state;
  return {
    key: `credit:${benefitKey(state)}`,
    card,
    title: remainingCents === null ? benefit.name : `${formatMoney(remainingCents)} credit`,
    detail: [remainingCents === null ? null : benefit.name, resetText(state)]
      .filter(Boolean)
      .join(' · '),
    benefit: state,
  };
}

export interface PurchaseOptions {
  /** Credits and offers that the merchant's name points to. */
  matching: Suggestion[];
  /** The card's other open credits and offers, since a phone's merchant name is often cryptic. */
  others: Suggestion[];
  /** No credit and no offer: the purchase only counts as spend. */
  plain: Suggestion;
}

/** `context.cards` holds the one chosen card, and `context.today` is the day of the purchase. */
export function purchaseOptions(context: WhichCardContext, card: CardInstance): PurchaseOptions {
  const { today, benefitStates, offers } = context;
  const matching = answer(context).filter((s) => s.benefit || s.offer);
  const shown = new Set(matching.map((s) => s.key));
  const credits = benefitStates.filter(canLog).map(creditOption);
  const added: Suggestion[] = offers
    .filter((o) => o.cardInstanceId === card.id && o.status === 'added' && o.expiresOn >= today)
    .map((offer) => ({
      key: `offer:${offer.id}`,
      card,
      title: `${formatMoney(offer.rewardCents)} back at ${offer.merchant}`,
      offer,
    }));
  return {
    matching,
    others: [...credits, ...added].filter((s) => !shown.has(s.key)),
    plain: {
      key: 'plain',
      card,
      title: 'No credit or offer',
      detail: 'Only counts the purchase as spend.',
    },
  };
}
