// A card's product, by name.
import { templateIdOn } from '../shared/cards/instance.ts';
import type { CardInstance, CardTemplate, Catalog, IsoDate } from '../shared/domain/index.ts';

/** `Example Bank Everyday`, without saying the bank twice. */
export function productName(template: CardTemplate | undefined): string {
  if (!template) return 'A card that isn’t in the catalog';
  const { issuerName, name } = template;
  return name.startsWith(issuerName) ? name : `${issuerName} ${name}`;
}

/** The product the account is on `date`. */
export const productOn = (
  card: CardInstance,
  catalog: Pick<Catalog, 'cards'>,
  date: IsoDate,
): CardTemplate | undefined => catalog.cards[templateIdOn(card, date)];

/** The catalog's products, by name. */
export const products = (catalog: Pick<Catalog, 'cards'>): CardTemplate[] =>
  Object.values(catalog.cards).toSorted((a, b) => productName(a).localeCompare(productName(b)));
