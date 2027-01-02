// The demo household's whole state, and its stored text.
import {
  SCHEMA_VERSION,
  type HouseholdData,
  type MemberId,
  type PersonalDiningSearch,
} from '../../shared/domain/index.ts';
import type { DemoSeed } from './seed-type.ts';

/** Never mutated: an edit makes new objects along the path it changes and keeps the others. */
export interface DemoState {
  data: HouseholdData;
  /** By member, as each may see only their own. */
  searches: Record<MemberId, PersonalDiningSearch[]>;
}

/** A copy that shares nothing with the original, and has what storage would keep: no `undefined` keys. */
export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const stateFromSeed = (seed: DemoSeed): DemoState =>
  copy({ data: seed.data, searches: { [seed.memberId]: seed.diningSearches } });

export const serializeState = (state: DemoState): string =>
  JSON.stringify({ schemaVersion: SCHEMA_VERSION, state });

/** `null` for anything this version didn't write. A demo is not worth migrating. */
export function parseState(text: string): DemoState | null {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(stored) || stored.schemaVersion !== SCHEMA_VERSION) return null;
  const { state } = stored;
  if (!isRecord(state) || !isRecord(state.data) || !isRecord(state.searches)) return null;
  const { data, searches } = state;
  const valid =
    hasId(data.settings) &&
    isList(data.ledger, 'eventId') &&
    ITEM_KEYS.every((key) => isList(data[key], 'id')) &&
    Object.values(searches).every((list) => isList(list, 'id'));
  return valid ? (state as unknown as DemoState) : null;
}

const ITEM_KEYS = [
  'members',
  'cards',
  'vouchers',
  'offers',
  'diningSpots',
  'enrollments',
  'aliases',
  'preferences',
] as const satisfies readonly (keyof HouseholdData)[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasId = (value: unknown, key = 'id') => isRecord(value) && typeof value[key] === 'string';
const isList = (value: unknown, key: string) =>
  Array.isArray(value) && value.every((item) => hasId(item, key));

/** `next`, with the objects of `old` wherever they say the same, so watchers hear only of what changed. */
export function reconcile(old: DemoState, next: DemoState): DemoState {
  const a = old.data;
  const b = next.data;
  return {
    data: {
      settings: keep(a.settings, b.settings),
      members: keepItems(a.members, b.members),
      cards: keepItems(a.cards, b.cards),
      ledger: keepItems(a.ledger, b.ledger),
      vouchers: keepItems(a.vouchers, b.vouchers),
      offers: keepItems(a.offers, b.offers),
      diningSpots: keepItems(a.diningSpots, b.diningSpots),
      enrollments: keepItems(a.enrollments, b.enrollments),
      aliases: keepItems(a.aliases, b.aliases),
      preferences: keepItems(a.preferences, b.preferences),
    },
    searches: Object.fromEntries(
      Object.entries(next.searches).map(([id, list]) => [
        id,
        keepItems(old.searches[id] ?? [], list),
      ]),
    ),
  };
}

/** `old` when both say the same. */
export const keep = <T>(old: T, next: T): T =>
  JSON.stringify(old) === JSON.stringify(next) ? old : next;

function keepItems<T>(old: T[], next: T[]): T[] {
  const known = new Map(old.map((item) => [JSON.stringify(item), item]));
  const items = next.map((item) => known.get(JSON.stringify(item)) ?? item);
  return items.length === old.length && items.every((item, i) => item === old[i]) ? old : items;
}
