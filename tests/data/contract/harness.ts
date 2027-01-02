import { expect, vi } from 'vitest';
import type { HouseholdRepository } from '../../../src/data/repository.ts';
import type { Watchable } from '../../../src/data/watchable.ts';
import type {
  CardInstance,
  HouseholdData,
  LedgerEvent,
  MemberId,
} from '../../../src/shared/domain/index.ts';
import { CARD } from '../fixture.ts';

export interface RepositoryHarness {
  /** A repository on a store that holds exactly `seed`. */
  create(
    seed: HouseholdData,
    memberId: MemberId,
    clock: () => Date,
  ): Promise<{
    repository: HouseholdRepository;
    /** A second session on the same store, as on another device. */
    asMember?(memberId: MemberId): Promise<HouseholdRepository>;
    destroy(): Promise<void>;
  }>;
}

export interface Session {
  repository: HouseholdRepository;
  asMember?(memberId: MemberId): Promise<HouseholdRepository>;
  setClock(instant: string): void;
}

/** Opens a session that is destroyed after the test. Without arguments: Robin in the fixture household. */
export type Open = (seed?: HouseholdData, memberId?: MemberId) => Promise<Session>;

export function observe<T>(watchable: Watchable<T>) {
  const values: T[] = [];
  const errors: Error[] = [];
  const stop = watchable.watch(
    (value) => values.push(value),
    (error) => errors.push(error),
  );
  return {
    values,
    stop,
    /** Waits until the newest value passes, as an adapter need not call watchers at once. */
    async until(check: (value: T) => void): Promise<T> {
      return vi.waitFor(() => {
        expect(errors).toEqual([]);
        expect(values.length).toBeGreaterThan(0);
        const value = values.at(-1) as T;
        check(value);
        return value;
      });
    },
  };
}

export async function eventually<T>(
  watchable: Watchable<T>,
  check: (value: T) => void = () => undefined,
): Promise<T> {
  const watcher = observe(watchable);
  try {
    return await watcher.until(check);
  } finally {
    watcher.stop();
  }
}

export function byId<T extends { id: string }>(items: readonly T[], id: string): T {
  const item = items.find((other) => other.id === id);
  if (!item) throw new Error(`no item ${id}`);
  return item;
}

export const cardOf = async (
  repository: HouseholdRepository,
  check: (card: CardInstance) => void = () => undefined,
  id = CARD,
): Promise<CardInstance> =>
  byId(await eventually(repository.cards, (cards) => check(byId(cards, id))), id);

/** The three counters of the fixture's first card: sign-up bonus, calendar year, cardmember year. */
export const counters = (card: CardInstance) => [
  card.signupBonus?.spend.cents,
  card.spendByPeriod?.['2030']?.cents,
  card.spendByPeriod?.CY2030?.cents,
];

export const expectCounters = (repository: HouseholdRepository, ...cents: number[]) =>
  cardOf(repository, (card) => expect(counters(card)).toEqual(cents));

export const ids = (events: readonly LedgerEvent[]) => events.map((e) => e.eventId).sort();

/** With every list in one order, as adapters promise none. */
export const sorted = (data: HouseholdData): HouseholdData => {
  const order = <T extends { id: string }>(items: T[]) =>
    items.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  return {
    settings: data.settings,
    members: order(data.members),
    cards: order(data.cards),
    ledger: data.ledger.toSorted((a, b) => (a.eventId < b.eventId ? -1 : 1)),
    vouchers: order(data.vouchers),
    offers: order(data.offers),
    diningSpots: order(data.diningSpots),
    enrollments: order(data.enrollments),
    aliases: order(data.aliases),
    preferences: order(data.preferences),
  };
};
