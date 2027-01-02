// Every change to the demo household as a function from one state to the next. One that throws changes nothing.
import {
  MAX_ALIASES,
  SCHEMA_VERSION,
  aliasesToEvict,
  type CardInstance,
  type CardInstanceId,
  type Cents,
  type ClaimEvent,
  type HouseholdBackup,
  type HouseholdData,
  type IsoDate,
  type LearnedAlias,
  type LedgerEvent,
  type MemberId,
  type Patch,
  type SpendApplied,
  type SpendCounter,
  type SpendCounterRef,
  type VoidEvent,
} from '../../shared/domain/index.ts';
import { correctedSpend, spendToReverse } from '../../shared/ledger/spend.ts';
import type { RestoreResult } from '../repository.ts';
import { copy, keep, type DemoState } from './state.ts';

export const withData = (state: DemoState, data: Partial<HouseholdData>): DemoState => ({
  ...state,
  data: { ...state.data, ...data },
});

// Lists

export function putItem<T extends { id: string }>(items: T[], item: T): T[] {
  const index = items.findIndex((other) => other.id === item.id);
  const old = items[index];
  if (!old) return [...items, item];
  const kept = keep(old, item);
  return kept === old ? items : items.with(index, kept);
}

export function removeItem<T extends { id: string }>(items: T[], id: string): T[] {
  return items.some((item) => item.id === id) ? items.filter((item) => item.id !== id) : items;
}

export function changeItem<T extends { id: string }>(
  items: T[],
  id: string,
  change: (item: T) => T,
): T[] {
  const item = items.find((other) => other.id === id);
  if (!item) throw new Error(`There is no item ${id} to change.`);
  return putItem(items, change(item));
}

/** `null` clears a key. */
export function applyPatch<T extends { id: string }>(item: T, patch: Patch<T>): T {
  const merged = { ...item, ...copy(patch), id: item.id };
  return keep(
    item,
    Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null)) as T,
  );
}

export const withoutKey = <V>(map: Record<string, V> | undefined, key: string) =>
  Object.fromEntries(Object.entries(map ?? {}).filter(([other]) => other !== key));

// Spend counters

/** Changes one counter. A sign-up bonus the card doesn't have is left alone. */
export function changeCounter(
  card: CardInstance,
  ref: SpendCounterRef,
  change: (counter: SpendCounter) => SpendCounter,
): CardInstance {
  if (ref.kind === 'signup_bonus') {
    const bonus = card.signupBonus;
    return bonus ? { ...card, signupBonus: { ...bonus, spend: change(bonus.spend) } } : card;
  }
  const counter = card.spendByPeriod?.[ref.periodKey] ?? { cents: 0 };
  return {
    ...card,
    spendByPeriod: { ...card.spendByPeriod, [ref.periodKey]: change(counter) },
  };
}

export const addToCounters = (
  card: CardInstance,
  refs: readonly SpendCounterRef[],
  cents: Cents,
): CardInstance =>
  refs.reduce(
    (next, ref) => changeCounter(next, ref, (c) => ({ ...c, cents: c.cents + cents })),
    card,
  );

const refsOf = (spend: SpendApplied): SpendCounterRef[] => [
  ...(spend.signupBonus ? [{ kind: 'signup_bonus' as const }] : []),
  ...spend.periodKeys.map((periodKey) => ({ kind: 'period' as const, periodKey })),
];

// The ledger

export const findEvent = (state: DemoState, eventId: string): LedgerEvent | undefined =>
  state.data.ledger.find((event) => event.eventId === eventId);

const isVoided = (state: DemoState, eventId: string) =>
  state.data.ledger.some((event) => event.type === 'void' && event.voidsEventId === eventId);

export function appendClaim(state: DemoState, event: ClaimEvent): DemoState {
  if (findEvent(state, event.eventId)) return state;
  const { spend } = event;
  return withData(state, {
    ledger: [...state.data.ledger, event],
    ...(spend && {
      cards: changeItem(state.data.cards, event.cardInstanceId, (card) =>
        addToCounters(card, refsOf(spend), spend.cents),
      ),
    }),
  });
}

export function voidClaim(state: DemoState, event: VoidEvent): DemoState {
  if (isVoided(state, event.voidsEventId)) return state;
  const claim = findEvent(state, event.voidsEventId);
  if (claim?.type !== 'claim') throw new Error('There is no such claim to undo.');
  const { spend } = claim;
  const card = state.data.cards.find((other) => other.id === claim.cardInstanceId);
  return withData(state, {
    ledger: [...state.data.ledger, event],
    ...(spend &&
      card && {
        cards: putItem(
          state.data.cards,
          addToCounters(card, spendToReverse(claim, card), -spend.cents),
        ),
      }),
  });
}

export function replaceClaim(state: DemoState, event: VoidEvent, claim: ClaimEvent): DemoState {
  const voided = isVoided(state, event.voidsEventId);
  const logged = findEvent(state, claim.eventId) !== undefined;
  // The same correction again, as in a retry.
  if (voided && logged) return state;
  if (voided) throw new Error('This claim was already undone or corrected.');
  if (logged) throw new Error('The correction needs an id of its own.');
  const old = findEvent(state, event.voidsEventId);
  const card = state.data.cards.find((other) => other.id === claim.cardInstanceId);
  const spend =
    claim.spend && card && old?.type === 'claim' && old.cardInstanceId === card.id
      ? correctedSpend(old, card, claim.spend)
      : claim.spend;
  return appendClaim(voidClaim(state, event), { ...claim, ...(spend && { spend }) });
}

// Learned phrases

export function saveAlias(aliases: LearnedAlias[], alias: LearnedAlias): LearnedAlias[] {
  const old = aliases.find((other) => other.id === alias.id);
  if (old?.source === 'member' && alias.source === 'ai') return aliases;
  const evicted = new Set(aliasesToEvict(aliases, alias));
  const kept = evicted.size > 0 ? aliases.filter((other) => !evicted.has(other.id)) : aliases;
  return putItem(kept, alias);
}

export function touchAlias(aliases: LearnedAlias[], id: string, on: IsoDate): LearnedAlias[] {
  const alias = aliases.find((other) => other.id === id);
  return alias && alias.lastUsedOn < on ? putItem(aliases, { ...alias, lastUsedOn: on }) : aliases;
}

// Restore

export const cardIn = (
  state: DemoState,
  id: CardInstanceId,
  change: (card: CardInstance) => CardInstance,
): DemoState => withData(state, { cards: changeItem(state.data.cards, id, change) });

export function restore(
  state: DemoState,
  backup: HouseholdBackup,
  memberId: MemberId,
): { state: DemoState; result: RestoreResult } {
  if (backup.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`This backup has version ${backup.schemaVersion}, not ${SCHEMA_VERSION}.`);
  }
  const old = state.data;
  const from = copy(backup.data);
  const ownPreferences = from.preferences.filter((preferences) => preferences.id === memberId);
  const known = new Set(old.ledger.map((event) => event.eventId));
  const events: LedgerEvent[] = [];
  for (const event of from.ledger) {
    if (known.has(event.eventId)) continue;
    known.add(event.eventId);
    events.push(asRestoredBy(memberId, event));
  }
  const lists = [
    from.members,
    from.cards,
    from.vouchers,
    from.offers,
    from.diningSpots,
    from.enrollments,
    from.aliases,
    ownPreferences,
  ];
  return {
    state: withData(state, {
      // The backup may be another household's; this one keeps its identity.
      settings: keep(old.settings, { ...from.settings, id: old.settings.id }),
      members: from.members.reduce(putItem, old.members),
      cards: from.cards.reduce(putItem, old.cards),
      ledger: events.length > 0 ? [...old.ledger, ...events] : old.ledger,
      vouchers: from.vouchers.reduce(putItem, old.vouchers),
      offers: from.offers.reduce(putItem, old.offers),
      diningSpots: from.diningSpots.reduce(putItem, old.diningSpots),
      enrollments: from.enrollments.reduce(putItem, old.enrollments),
      aliases: restoreAliases(old.aliases, from.aliases),
      preferences: ownPreferences.reduce(putItem, old.preferences),
    }),
    result: {
      eventsAdded: events.length,
      itemsWritten: 1 + lists.reduce((sum, list) => sum + list.length, 0),
    },
  };
}

/** `updatedAt` stays, since `spendToReverse` compares it with the time a counter was set. */
function asRestoredBy(memberId: MemberId, event: LedgerEvent): LedgerEvent {
  const { originalUpdatedBy, ...rest } = event;
  const author = originalUpdatedBy ?? event.updatedBy;
  return {
    ...rest,
    updatedBy: memberId,
    ...(author !== memberId && { originalUpdatedBy: author }),
  };
}

/** All at once and not one by one: evicting on the way would make a second restore end differently. */
function restoreAliases(old: LearnedAlias[], from: LearnedAlias[]): LearnedAlias[] {
  const merged = from.reduce((aliases, alias) => {
    const existing = aliases.find((other) => other.id === alias.id);
    return existing?.source === 'member' && alias.source === 'ai'
      ? aliases
      : putItem(aliases, alias);
  }, old);
  // Room for one more than the limit, as the function also counts a phrase that is about to come in.
  const incoming: LearnedAlias = { id: '', categoryIds: [], source: 'ai', lastUsedOn: '' };
  const evicted = new Set(aliasesToEvict(merged, incoming, MAX_ALIASES + 1));
  return evicted.size > 0 ? merged.filter((alias) => !evicted.has(alias.id)) : merged;
}
