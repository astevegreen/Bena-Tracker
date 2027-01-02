// The household repository for the demo: everything in memory, saved as one text, and nothing sent anywhere.
import {
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_PUSH_PREFERENCES,
  SCHEMA_VERSION,
  type ClaimDraft,
  type ClaimEvent,
  type HouseholdData,
  type IsoDate,
  type LedgerEvent,
  type MemberPreferences,
  type VoidEvent,
} from '../../shared/domain/index.ts';
import { addToCounters, changeCounter } from '../../shared/ledger/spend.ts';
import {
  newId,
  voidIdOf,
  type CardCollection,
  type Collection,
  type HouseholdRepository,
  type Ledger,
  type RestoreResult,
  type SyncStatus,
} from '../repository.ts';
import type { Watchable } from '../watchable.ts';
import {
  appendClaim,
  applyPatch,
  cardIn,
  changeItem,
  findEvent,
  putItem,
  removeItem,
  replaceClaim,
  restore,
  saveAlias,
  touchAlias,
  voidClaim,
  withData,
  withoutKey,
} from './edits.ts';
import { createHub } from './live.ts';
import type { DemoSeed } from './seed-type.ts';
import { copy, parseState, reconcile, serializeState, stateFromSeed } from './state.ts';
import type { DemoState } from './state.ts';
import type { DemoStore } from './storage.ts';

export interface DemoRepository extends HouseholdRepository {
  /** Back to a new seed, in every tab. */
  reset(): Promise<void>;
}

export interface DemoRepositoryOptions {
  seed: () => DemoSeed;
  store: DemoStore;
  now?: () => Date;
}

const NO_BONUS = 'This card has no sign-up bonus.';

export function createDemoRepository(options: DemoRepositoryOptions): DemoRepository {
  const { seed, store, now = () => new Date() } = options;

  const firstSeed = seed();
  const { memberId } = firstSeed;
  // The store's text that `state` already takes into account. `undefined`: the store couldn't be read.
  let seen = readStore();
  // A fresh seed isn't saved until something changes, so an untouched demo has today's dates on every visit.
  let state = (seen && parseState(seen)) || stateFromSeed(firstSeed);
  // A failed write left the store behind: go on in memory, and don't let its old text undo anything.
  let ahead = false;

  const hub = createHub(() => state);
  const stopListening = store.subscribe(() => {
    pull();
    hub.notify();
  });

  function readStore(): string | null | undefined {
    try {
      return store.read();
    } catch {
      return undefined;
    }
  }

  /** Takes over what another tab saved. */
  function pull() {
    if (ahead) return;
    const text = readStore();
    if (text === undefined || text === seen) return;
    seen = text;
    const next = text === null ? stateFromSeed(seed()) : parseState(text);
    if (next) state = reconcile(state, next);
  }

  /** Runs at once, so watchers have the change before the promise settles. */
  function change(edit: (state: DemoState) => DemoState): Promise<void> {
    try {
      // Another tab may have written since: editing its state, not ours, is what keeps both changes.
      pull();
      const next = edit(state);
      if (next !== state) {
        state = next;
        save();
      }
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      hub.notify();
    }
  }

  function save() {
    const text = serializeState(state);
    // Before the write: the store may call back during it.
    seen = text;
    ahead = false;
    try {
      store.write(text);
    } catch {
      ahead = true;
    }
  }

  function collection<T extends { id: string }>(
    get: (state: DemoState) => T[],
    set: (state: DemoState, items: T[]) => DemoState,
  ): Collection<T> {
    const edit = (change_: (items: T[]) => T[]) =>
      change((current) => {
        const items = get(current);
        const next = change_(items);
        return next === items ? current : set(current, next);
      });
    return {
      ...hub.live(get, (items): readonly T[] => items),
      put: (item) => {
        const added = copy(item);
        return edit((items) => putItem(items, added));
      },
      patch: (id, patch) =>
        edit((items) => changeItem(items, id, (item) => applyPatch(item, patch))),
      remove: (id) => edit((items) => removeItem(items, id)),
    };
  }

  const cards: CardCollection = {
    ...collection(
      (s) => s.data.cards,
      (s, items) => withData(s, { cards: items }),
    ),
    setQuarterActivated: (id, quarter, activated) =>
      change((s) =>
        cardIn(s, id, (card) => ({
          ...card,
          activatedQuarters: { ...card.activatedQuarters, [quarter]: activated },
        })),
      ),
    setCapReached: (id, rateId, periodKey, reached) =>
      change((s) =>
        cardIn(s, id, (card) => ({
          ...card,
          capReached: {
            ...card.capReached,
            [rateId]: { ...card.capReached?.[rateId], [periodKey]: reached },
          },
        })),
      ),
    setRotatingCategories: (id, quarter, categoryIds) =>
      change((s) =>
        cardIn(s, id, (card) => ({
          ...card,
          rotatingCategories: {
            ...withoutKey(card.rotatingCategories, quarter),
            ...(categoryIds && { [quarter]: [...categoryIds] }),
          },
        })),
      ),
    patchSignupBonus: (id, patch) =>
      change((s) =>
        cardIn(s, id, (card) => {
          if (!card.signupBonus) throw new Error(NO_BONUS);
          const { spend } = card.signupBonus;
          return { ...card, signupBonus: { ...applyPatch(card.signupBonus, patch), spend } };
        }),
      ),
    setChosenCategories: (id, rateId, categoryIds) =>
      change((s) =>
        cardIn(s, id, (card) => ({
          ...card,
          chosenCategories: {
            ...withoutKey(card.chosenCategories, rateId),
            ...(categoryIds && { [rateId]: [...categoryIds] }),
          },
        })),
      ),
    calibrateSpend: (id, counter, cents, asOf) =>
      change((s) =>
        cardIn(s, id, (card) => {
          if (counter.kind === 'signup_bonus' && !card.signupBonus) {
            throw new Error(NO_BONUS);
          }
          return changeCounter(card, counter, () => ({ cents, asOf, setAt: now().toISOString() }));
        }),
      ),
    addSpend: (id, counters, cents) =>
      change((s) => cardIn(s, id, (card) => addToCounters(card, counters, cents))),
  };

  // One object per question, for `useLive`.
  const questions = new Map<string, Watchable<readonly LedgerEvent[]>>();
  const events = (question: string[], matches: (event: LedgerEvent) => boolean) => {
    const key = JSON.stringify(question);
    const known = questions.get(key);
    if (known) return known;
    const live = hub.live(
      (s) => s.data.ledger,
      (all): readonly LedgerEvent[] => all.filter(matches),
    );
    questions.set(key, live);
    return live;
  };

  const claimFrom = (draft: ClaimDraft): ClaimEvent => ({
    ...copy(draft),
    type: 'claim',
    eventId: draft.eventId ?? newId(),
    updatedBy: memberId,
    updatedAt: now().toISOString(),
  });
  const voidOf = (claim: ClaimEvent): VoidEvent => ({
    type: 'void',
    eventId: voidIdOf(claim),
    voidsEventId: claim.eventId,
    cardInstanceId: claim.cardInstanceId,
    benefitId: claim.benefitId,
    ...(claim.memberId !== undefined && { memberId: claim.memberId }),
    periodKey: claim.periodKey,
    claimedOn: claim.claimedOn,
    updatedBy: memberId,
    updatedAt: now().toISOString(),
  });
  /** The ledger's own event when it had one with this id. */
  const logged = <T extends LedgerEvent>(event: T, saved: Promise<void>) => {
    const stored = findEvent(state, event.eventId);
    return { event: stored?.type === event.type ? (stored as T) : event, saved };
  };

  const ledger: Ledger = {
    since: (from) => events(['since', from], (event) => event.claimedOn >= from),
    ofBenefit: (cardInstanceId, benefitId) =>
      events(
        ['benefit', cardInstanceId, benefitId],
        (event) => event.cardInstanceId === cardInstanceId && event.benefitId === benefitId,
      ),
    between: (from: IsoDate, to: IsoDate) =>
      Promise.resolve(
        state.data.ledger.filter((event) => event.claimedOn >= from && event.claimedOn <= to),
      ),
    append(draft) {
      const event = claimFrom(draft);
      return logged(
        event,
        change((s) => appendClaim(s, event)),
      );
    },
    void(claim) {
      const event = voidOf(claim);
      return logged<LedgerEvent>(
        event,
        change((s) => voidClaim(s, event)),
      );
    },
    replace(claim, draft) {
      const event = claimFrom(draft);
      return logged(
        event,
        change((s) => replaceClaim(s, voidOf(claim), event)),
      );
    },
  };

  type ListKey = 'members' | 'vouchers' | 'offers' | 'diningSpots' | 'enrollments';
  const list = <K extends ListKey>(key: K) =>
    collection<HouseholdData[K][number]>(
      (s) => s.data[key],
      (s, items) => withData(s, { [key]: items }),
    );

  const aliases = (edit: (items: HouseholdData['aliases']) => HouseholdData['aliases']) =>
    change((s) => {
      const next = edit(s.data.aliases);
      return next === s.data.aliases ? s : withData(s, { aliases: next });
    });

  const defaultPreferences: MemberPreferences = {
    id: memberId,
    calendar: DEFAULT_CALENDAR_PREFERENCES,
    push: DEFAULT_PUSH_PREFERENCES,
  };
  const ownPreferences = (all: MemberPreferences[]) =>
    all.find((preferences) => preferences.id === memberId) ?? defaultPreferences;
  const noSearches: DemoState['searches'][string] = [];

  return {
    householdId: state.data.settings.id,
    memberId,
    settings: {
      ...hub.live(
        (s) => s.data.settings,
        (settings) => settings,
      ),
      patch: (patch) =>
        change((s) => {
          const settings = applyPatch(s.data.settings, patch);
          return settings === s.data.settings ? s : withData(s, { settings });
        }),
    },
    members: list('members'),
    cards,
    ledger,
    vouchers: list('vouchers'),
    offers: list('offers'),
    diningSpots: list('diningSpots'),
    enrollments: list('enrollments'),
    aliases: {
      ...hub.live(
        (s) => s.data.aliases,
        (items): HouseholdData['aliases'] => items,
      ),
      save: (alias) => {
        const added = copy(alias);
        return aliases((items) => saveAlias(items, added));
      },
      touch: (id, on) => aliases((items) => touchAlias(items, id, on)),
      remove: (id) => aliases((items) => removeItem(items, id)),
    },
    preferences: {
      ...hub.live((s) => s.data.preferences, ownPreferences),
      patch: (patch) =>
        change((s) => {
          const old = ownPreferences(s.data.preferences);
          const next = applyPatch(old, patch);
          return next === old ? s : withData(s, { preferences: putItem(s.data.preferences, next) });
        }),
    },
    diningSearches: collection(
      (s) => s.searches[memberId] ?? noSearches,
      (s, items) => ({ ...s, searches: { ...s.searches, [memberId]: items } }),
    ),
    sync: hub.live(
      () => null,
      (): SyncStatus => 'synced',
    ),

    exportBackup: () =>
      Promise.resolve({
        schemaVersion: SCHEMA_VERSION,
        exportedAt: now().toISOString(),
        data: copy(state.data),
      }),
    async restoreBackup(backup) {
      let result: RestoreResult = { eventsAdded: 0, itemsWritten: 0 };
      await change((s) => {
        const restored = restore(s, backup, memberId);
        result = restored.result;
        return restored.state;
      });
      return result;
    },
    reset() {
      state = reconcile(state, stateFromSeed(seed()));
      seen = null;
      ahead = false;
      try {
        store.clear();
      } catch {
        ahead = true;
      }
      hub.notify();
      return Promise.resolve();
    },
    close() {
      stopListening();
      hub.close();
      return Promise.resolve();
    },
  };
}
