// How the answer words people, places and cards.
import type { CardInstance, Catalog, Member, MemberId } from '../shared/domain/index.ts';

/** `A, B or C`. */
export function either(names: readonly string[]): string {
  const last = names.at(-1) ?? '';
  return names.length < 2 ? last : `${names.slice(0, -1).join(', ')} or ${last}`;
}

export const carries = (card: CardInstance, memberId: MemberId): boolean =>
  card.carriedBy.includes(memberId);

const NAMES = new Intl.ListFormat('en-US', { type: 'conjunction' });

/** Who has the card with them, for somebody who doesn't. */
export function whoCarries(card: CardInstance, members: readonly Member[]): string {
  if (card.carriedBy.length === 0) return 'Nobody carries this card';
  const names = members.filter(({ id }) => card.carriedBy.includes(id)).map(({ name }) => name);
  if (names.length === 0) return 'Someone else carries this card';
  return `${NAMES.format(names)} ${names.length === 1 ? 'carries' : 'carry'} this card`;
}

export const categoryName = (catalog: Catalog, id: string): string =>
  catalog.categories[id]?.name ?? id;

/** Inside a sentence: `Dining` becomes `dining`, `EV charging` stays. */
export function inText(name: string): string {
  return /^\p{Lu}\p{Ll}|^\p{Lu} /u.test(name) ? name[0]?.toLowerCase() + name.slice(1) : name;
}

/** `3x UR` for points and miles, `2% back` for cash. Never what points are worth. */
export function earning(catalog: Catalog, multiplier: number, currencyId: string): string {
  const currency = catalog.currencies[currencyId];
  if (currency?.kind === 'cash') return `${multiplier}% back`;
  return `${multiplier}x ${currency?.shortName ?? currencyId}`;
}
