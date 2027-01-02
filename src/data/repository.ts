// The household's shared record, as the app reads and writes it. Two adapters implement it: the demo household
// (`src/data/demo/`) and the real backend. `tests/data/repository-contract.ts` is what "implements" means: every
// adapter runs that suite.
//
// Writes, for every method that returns a promise of nothing:
// - Watchers see the change at once, before the promise settles and with no connection.
// - The promise resolves when the store has accepted the write. Offline that may be much later, so the interface
//   never waits for it: it only handles a rejection, after which watchers see the old value again.
import type {
  BenefitId,
  CardInstance,
  CardInstanceId,
  CategoryId,
  Cents,
  ClaimDraft,
  ClaimEvent,
  DiningSpot,
  Enrollment,
  EventId,
  HouseholdBackup,
  HouseholdId,
  HouseholdSettings,
  IsoDate,
  LearnedAlias,
  LedgerEvent,
  Member,
  MemberId,
  MemberPreferences,
  Patch,
  PeriodKey,
  PersonalDiningSearch,
  SignupBonus,
  SpendCounterRef,
  TargetedOffer,
  Voucher,
} from '../shared/domain/index.ts';
import type { Watchable } from './watchable.ts';

/** Every item, in no promised order. */
export interface Collection<T extends { id: string }> extends Watchable<readonly T[]> {
  /** Creates the item, or replaces the one with its id. */
  put(item: T): Promise<void>;
  /** Changes only the named keys, so two people editing different fields both win. Rejects when there is no item. */
  patch(id: string, patch: Patch<T>): Promise<void>;
  /** Removing what isn't there is fine. */
  remove(id: string): Promise<void>;
}

/** One document that always exists. */
export interface Document<T extends { id: string }> extends Watchable<T> {
  patch(patch: Patch<T>): Promise<void>;
}

export interface CardCollection extends Collection<CardInstance> {
  // Each of these changes one entry of a map or one counter, so simultaneous edits don't overwrite each other.
  // `patch` with the whole map or the whole sign-up bonus would: use it only to add a bonus or to remove one.
  /** Edits the sign-up bonus and leaves its `spend` alone. Rejects when the card has none. */
  patchSignupBonus(id: CardInstanceId, patch: Patch<Omit<SignupBonus, 'spend'>>): Promise<void>;
  /** What the member picked for a rate with `choice`; `null` for nothing. */
  setChosenCategories(
    id: CardInstanceId,
    rateId: string,
    categoryIds: CategoryId[] | null,
  ): Promise<void>;
  setQuarterActivated(id: CardInstanceId, quarter: PeriodKey, activated: boolean): Promise<void>;
  setCapReached(
    id: CardInstanceId,
    rateId: string,
    periodKey: PeriodKey,
    reached: boolean,
  ): Promise<void>;
  /** `null` goes back to the catalog's categories for that quarter. */
  setRotatingCategories(
    id: CardInstanceId,
    quarter: PeriodKey,
    categoryIds: CategoryId[] | null,
  ): Promise<void>;
  /**
   * Sets a counter to what a statement says, its `asOf` day, and `setAt` to now. Every purchase logged so far is
   * taken as part of `cents`, so add the ones after `asOf` that the statement doesn't have yet.
   */
  calibrateSpend(
    id: CardInstanceId,
    counter: SpendCounterRef,
    cents: Cents,
    asOf: IsoDate,
  ): Promise<void>;
  /**
   * Adds a purchase that used no benefit to its counters, atomically; a negative amount takes it back. A purchase
   * that did use one goes through `Ledger.append`.
   */
  addSpend(id: CardInstanceId, counters: readonly SpendCounterRef[], cents: Cents): Promise<void>;
}

/** An event that watchers already have, and the promise that the store has it too. */
export interface Logged<T extends LedgerEvent = LedgerEvent> {
  event: T;
  saved: Promise<void>;
}

/**
 * The claims ledger. It only grows: there is no update and no delete. Each call is one atomic write: an event and
 * its spend increments land together or not at all.
 */
export interface Ledger {
  /** Live events whose `claimedOn` is `from` or later. Use `recentLedgerStart` for it: older years are loaded below. */
  since(from: IsoDate): Watchable<readonly LedgerEvent[]>;
  /**
   * Every event of one benefit on one card, all years. For the few credits that come back after several years, or
   * never: a void of an old claim has the old day, so `since` would miss it.
   */
  ofBenefit(
    cardInstanceId: CardInstanceId,
    benefitId: BenefitId,
  ): Watchable<readonly LedgerEvent[]>;
  /** Events with `claimedOn` from `from` to `to`, both included. */
  between(from: IsoDate, to: IsoDate): Promise<LedgerEvent[]>;
  /**
   * Logs a claim and adds `draft.spend` to the card's counters. An `eventId` that is already in the ledger changes
   * nothing, counters included.
   */
  append(draft: ClaimDraft): Logged<ClaimEvent>;
  /**
   * Undoes a claim: appends a void, and subtracts what `spendToReverse` says. Voiding a claim again adds no second
   * subtraction: the void's id is `voidIdOf(claim)`, so a second one, even from another device that was offline, is
   * an id the ledger already has.
   */
  void(claim: ClaimEvent): Logged;
  /**
   * Voids `claim` and logs `draft` in one write, with the spend that `correctedSpend` leaves: how an amount or a
   * status is corrected. When `claim` is already
   * voided, `saved` rejects and nothing is added, so two corrections of one claim can't both count.
   */
  replace(claim: ClaimEvent, draft: ClaimDraft): Logged<ClaimEvent>;
}

export interface AliasCollection extends Watchable<readonly LearnedAlias[]> {
  /**
   * Saves an alias, and evicts per `aliasesToEvict` to stay within `MAX_ALIASES`. An `ai` alias never replaces a
   * `member` one. An alias with an empty id, from a phrase without a letter or digit, is ignored.
   */
  save(alias: LearnedAlias): Promise<void>;
  /** Notes that it was used. Writes only when `lastUsedOn` changes, so at most once a day. */
  touch(id: string, on: IsoDate): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface RestoreResult {
  /** Ledger events added. One that is already there is kept as it is. */
  eventsAdded: number;
  /** Other items created or replaced. */
  itemsWritten: number;
}

/** `offline`: changes are kept on this device and sent later. */
export type SyncStatus = 'synced' | 'saving' | 'offline';

export interface HouseholdRepository {
  readonly householdId: HouseholdId;
  /** The signed-in member: the author of every event this repository writes. */
  readonly memberId: MemberId;

  readonly settings: Document<HouseholdSettings>;
  readonly members: Collection<Member>;
  readonly cards: CardCollection;
  readonly ledger: Ledger;
  readonly vouchers: Collection<Voucher>;
  readonly offers: Collection<TargetedOffer>;
  readonly diningSpots: Collection<DiningSpot>;
  readonly enrollments: Collection<Enrollment>;
  readonly aliases: AliasCollection;
  /** The signed-in member's own; `DEFAULT_*_PREFERENCES` until they change something. */
  readonly preferences: Document<MemberPreferences>;
  /** The signed-in member's own. No other member can read them, and a backup leaves them out. */
  readonly diningSearches: Collection<PersonalDiningSearch>;
  readonly sync: Watchable<SyncStatus>;

  /** The whole household, all years. */
  exportBackup(): Promise<HouseholdBackup>;
  /**
   * Adds a backup to this household. Items replace the ones with the same id and nothing is deleted. Ledger events
   * are added when their id is new, as written by the signed-in member, with `originalUpdatedBy` naming the first
   * author when that was someone else. The cards' counters come from the backup's cards, brought up to date by
   * `restoredSpend` with what was logged and undone here since. A counter that was set from a statement after the
   * backup is back at its old value, and may need setting again. Restoring twice equals once. Preferences are restored for the signed-in member only.
   */
  restoreBackup(backup: HouseholdBackup): Promise<RestoreResult>;
  /** Releases listeners and connections. */
  close(): Promise<void>;
}

/** Makes ids for new items and events. */
export const newId = (): EventId => crypto.randomUUID();

/** The id of the one void a claim can have. */
export const voidIdOf = (claim: { eventId: EventId }): EventId => `void-${claim.eventId}`;
