// How the answer words dates, places and cards.
import type { CardInstance, Catalog, IsoDate, MemberId } from '../shared/domain/index.ts';

const DAY_MONTH = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

/** `1 July`, with the year when it isn't the one `today` is in. */
export function day(date: IsoDate, today: IsoDate): string {
  const text = DAY_MONTH.format(new Date(`${date}T00:00:00Z`));
  return date.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${date.slice(0, 4)}`;
}

/** `A, B or C`. */
export function either(names: readonly string[]): string {
  const last = names.at(-1) ?? '';
  return names.length < 2 ? last : `${names.slice(0, -1).join(', ')} or ${last}`;
}

export const carries = (card: CardInstance, memberId: MemberId): boolean =>
  card.carriedBy.includes(memberId);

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
