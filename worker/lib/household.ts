// The household as the Worker sees it: read-only, through the service account, which the Firestore rules don't bind.
// This file is the only one in the Worker that knows where each part is stored, as `firestore.rules` lays it down:
// - `allowlist/<address in lower case>`: who that address is
// - `households/<id>`: the settings, with a collection below it for each list of `HouseholdData`
// - a document's name is the item's id and not repeated in it; a ledger event's is its `eventId`
// - `aliases/all`: every learned phrase, in the maps `ai` and `member`
import {
  type CardInstance,
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_PUSH_PREFERENCES,
  type HouseholdData,
  type HouseholdId,
  type LearnedAlias,
  type MemberId,
  type MemberPreferences,
  type SpendCounter,
} from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';
import { getDocument, listDocuments, type StoredDocument } from './firestore-rest.ts';

/** Who an address on the allowlist is. */
export interface AllowlistEntry {
  householdId: HouseholdId;
  memberId: MemberId;
}

/** The entry of one address, given in lower case, or `null`. Costs one read. */
export async function readAllowlistEntry(env: Env, email: string): Promise<AllowlistEntry | null> {
  // A slash would name a document elsewhere. No entry can have one.
  if (email.includes('/')) return null;
  const { document } = await getDocument(env, ['allowlist', email]);
  return document && allowlistEntry(document);
}

/** Everyone who may sign in, without their addresses. An entry that is no use is left out. */
export async function listAllowlist(env: Env): Promise<AllowlistEntry[]> {
  return (await listDocuments(env, ['allowlist'])).flatMap((d) => allowlistEntry(d) ?? []);
}

/** The households this deployment serves, for the daily jobs: those with someone who may sign in. */
export async function listHouseholds(env: Env): Promise<HouseholdId[]> {
  const entries = await listAllowlist(env);
  return [...new Set(entries.map((entry) => entry.householdId))].toSorted();
}

export interface StoredHousehold {
  id: HouseholdId;
  data: HouseholdData;
}

/** Every household that has data. */
export async function readHouseholds(env: Env): Promise<StoredHousehold[]> {
  const households: StoredHousehold[] = [];
  for (const id of await listHouseholds(env)) {
    const data = await readHousehold(env, id);
    if (data) households.push({ id, data });
  }
  return households;
}

/**
 * Everything the household shares, or `null` when nobody has set it up yet. All parts are of one moment, so a claim
 * is never there without its purchase on the card.
 *
 * Costs one read for each document, and one for each empty collection: about the number of ledger events plus the
 * number of cards, vouchers, offers, restaurants and enrollments. The ledger alone grows, by some hundreds a year,
 * and the free plan allows 50,000 reads a day. It is always ten requests to Firestore, of the 50 that the free plan
 * gives a run. A daily job takes households from its `JobInput`, so that a run reads them once.
 */
export async function readHousehold(
  env: Env,
  householdId: HouseholdId,
): Promise<HouseholdData | null> {
  const home = ['households', householdId];
  const { document: settings, readTime } = await getDocument(env, home);
  if (!settings) return null;

  const list = async <T>(collection: string, idField = 'id'): Promise<T[]> => {
    const documents = await listDocuments(env, [...home, collection], readTime);
    return documents.map((d) => withId<T>(d, idField));
  };
  const [members, cards, ledger, vouchers, offers, diningSpots, enrollments, aliases, preferences] =
    await Promise.all([
      list<HouseholdData['members'][number]>('members'),
      list<HouseholdData['cards'][number]>('cards'),
      list<HouseholdData['ledger'][number]>('ledger', 'eventId'),
      list<HouseholdData['vouchers'][number]>('vouchers'),
      list<HouseholdData['offers'][number]>('offers'),
      list<HouseholdData['diningSpots'][number]>('diningSpots'),
      list<HouseholdData['enrollments'][number]>('enrollments'),
      listDocuments(env, [...home, 'aliases'], readTime),
      list<Partial<MemberPreferences> & { id: MemberId }>('preferences'),
    ]);
  return {
    settings: withId(settings, 'id'),
    members,
    cards: cards.map(withUsableCounters),
    ledger,
    vouchers,
    offers,
    diningSpots,
    enrollments,
    aliases: aliases.flatMap(learnedAliases),
    preferences: preferences.map((p) => ({
      calendar: DEFAULT_CALENDAR_PREFERENCES,
      push: DEFAULT_PUSH_PREFERENCES,
      ...p,
    })),
  };
}

/** An id is the document's name and not one of its fields. The rules have checked the rest when it was written. */
const withId = <T>({ id, data }: StoredDocument, idField: string): T =>
  ({ ...data, [idField]: id }) as T;

/**
 * The rules can't look inside `spendByPeriod` either. A counter without whole cents is left out, and the day and the
 * moment it was set from a statement count only together.
 */
function withUsableCounters(card: CardInstance): CardInstance {
  if (!card.spendByPeriod) return card;
  const stored = Object.entries(card.spendByPeriod) as [string, Partial<SpendCounter> | null][];
  const spendByPeriod: Record<string, SpendCounter> = {};
  for (const [periodKey, counter] of stored) {
    const { cents, asOf, setAt } = counter ?? {};
    if (!Number.isSafeInteger(cents)) continue;
    const fromStatement = typeof asOf === 'string' && typeof setAt === 'string';
    spendByPeriod[periodKey] = { cents: cents as number, ...(fromStatement && { asOf, setAt }) };
  }
  return { ...card, spendByPeriod };
}

/**
 * All phrases are in one document, in a map for each source. A member's own answer wins over the model's for the same
 * phrase. The rules can't look inside the maps, so an entry without its two fields is skipped here.
 */
function learnedAliases({ data }: StoredDocument): LearnedAlias[] {
  const byPhrase = new Map<string, LearnedAlias>();
  for (const source of ['ai', 'member'] as const) {
    const entries = (data[source] ?? {}) as Record<string, Partial<LearnedAlias> | null>;
    for (const [id, alias] of Object.entries(entries))
      if (Array.isArray(alias?.categoryIds) && typeof alias.lastUsedOn === 'string')
        byPhrase.set(id, { ...(alias as LearnedAlias), id, source });
  }
  return [...byPhrase.values()];
}

/** Entries are typed by hand in the Firebase console, so this one is checked as the rules check it. */
function allowlistEntry({ data }: StoredDocument): AllowlistEntry | null {
  const { householdId, memberId } = data;
  if (isId(householdId) && isId(memberId)) return { householdId, memberId };
  console.error('An allowlist entry has no usable householdId and memberId');
  return null;
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
