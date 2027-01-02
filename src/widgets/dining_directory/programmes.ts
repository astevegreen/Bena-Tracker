// The booking programmes the tab knows: where each one publishes its own list, and whose cards credit it.
import { templateIdOn } from '../../shared/cards/instance.ts';
import type { CardInstance, Catalog, IsoDate } from '../../shared/domain/index.ts';
import { metroFor } from './opentable-metros.ts';

export interface Programme {
  id: 'resy' | 'opentable';
  name: string;
  /** What the link opens. */
  list: string;
  /** How a credit's merchants name it. */
  merchant: RegExp;
  /** The programme's own page. */
  url: string;
}

export const PROGRAMMES: readonly Programme[] = [
  {
    id: 'resy',
    name: 'Resy',
    list: 'Resy Credit eligible restaurants',
    merchant: /\bresy\b/i,
    // Resy's city addresses show another city, without saying so, for a name they don't know.
    url: 'https://resy.com/resycredit',
  },
  {
    id: 'opentable',
    name: 'OpenTable',
    list: 'OpenTable Exclusive Tables for the Chase dining credit',
    merchant: /\bopentable\b/i,
    url: 'https://www.opentable.com/sapphire-reserve-exclusive-tables',
  },
];

/** The programme's list for `city` where it is sure to show that city, and its general page otherwise. */
export function listFor(programme: Programme, city: string): { url: string; metro?: string } {
  const metro = programme.id === 'opentable' ? metroFor(city) : undefined;
  return metro
    ? { url: `${programme.url}?metroId=${metro.id}`, metro: metro.name }
    : { url: programme.url };
}

/** A spot's programme as stored, by name. One this version doesn't know is shown as it is. */
export function programmeName(id: string): string {
  if (id === 'other') return 'Other';
  return PROGRAMMES.find((programme) => programme.id === id)?.name ?? id;
}

/** A plain map search, in Google's documented address form. */
export function mapsSearch(city: string): string {
  const place = city.trim();
  const query = place ? `restaurants in ${place}` : 'restaurants';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** The programmes that an open card has a dining credit for today, by what the catalog says of each credit. */
export function creditedProgrammes(
  cards: readonly CardInstance[],
  catalog: Catalog,
  today: IsoDate,
): ReadonlySet<Programme['id']> {
  const merchants = cards
    .filter((card) => card.status === 'open')
    .flatMap((card) => catalog.cards[templateIdOn(card, today)]?.benefits ?? [])
    .filter(
      (benefit) =>
        benefit.category === 'dining' &&
        (benefit.effectiveFrom ?? today) <= today &&
        (benefit.effectiveTo ?? today) >= today,
    )
    .flatMap((benefit) => benefit.merchants ?? []);
  return new Set(
    PROGRAMMES.filter(({ merchant }) => merchants.some((name) => merchant.test(name))).map(
      ({ id }) => id,
    ),
  );
}

/** Credited ones first, each group in its usual order. */
export const orderProgrammes = (credited: ReadonlySet<Programme['id']>): Programme[] =>
  PROGRAMMES.toSorted((a, b) => Number(credited.has(b.id)) - Number(credited.has(a.id)));
