// Offers added to a card that this purchase would redeem.
import { formatDay } from '../../ledger-ui/index.ts';
import { formatMoney } from '../../ui/money-format.ts';
import { isWithin, namesMerchant } from '../matcher.ts';
import { defineWhichCardSource } from '../types.ts';

export default defineWhichCardSource({
  id: 'offers',
  order: 20,
  suggest: ({ query, today, cards, offers, catalog }) => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    return offers
      .filter((offer) => offer.status === 'added' && offer.expiresOn >= today)
      .map((offer) => ({
        offer,
        named: namesMerchant(catalog, query.phrase, offer.merchant),
        category: (offer.categoryIds ?? []).some((id) =>
          query.categoryIds.some((category) => isWithin(catalog, category, id)),
        ),
      }))
      .filter(({ named, category }) => named || category)
      .toSorted(
        (a, b) =>
          Number(b.named) - Number(a.named) || a.offer.expiresOn.localeCompare(b.offer.expiresOn),
      )
      .flatMap(({ offer }) => {
        const card = byId.get(offer.cardInstanceId);
        if (!card) return [];
        const minimum =
          offer.minSpendCents > 0 ? ` on ${formatMoney(offer.minSpendCents)} or more` : '';
        return {
          key: `offer:${offer.id}`,
          card,
          title: `${formatMoney(offer.rewardCents)} back at ${offer.merchant}${minimum}`,
          detail: `Offer, ends ${formatDay(offer.expiresOn, today)}`,
          valueCents: offer.rewardCents,
          offer,
        };
      });
  },
});
