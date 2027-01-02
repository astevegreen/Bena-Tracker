// The whole household out, and a backup in. Both ask the server: a device may have only the recent part.
import {
  doc,
  getDocFromServer,
  getDocsFromServer,
  setDoc,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import {
  SCHEMA_VERSION,
  type ClaimEvent,
  type HouseholdBackup,
  type HouseholdData,
  type LedgerEvent,
  type MemberId,
  type VoidEvent,
} from '../../shared/domain/index.ts';
import { restoredSpend } from '../../shared/ledger/spend.ts';
import { voidIdOf, type RestoreResult } from '../repository.ts';
import type { Aliases } from './aliases.ts';
import {
  copy,
  eventToStored,
  readAliases,
  readCard,
  readEvent,
  readItem,
  readPreferences,
  readSettings,
  toStored,
  type Decode,
} from './documents.ts';
import { isOffline, isRefusal } from './errors.ts';
import type { HouseholdRefs } from './refs.ts';
import type { Sync } from './sync.ts';

export interface BackupOptions {
  db: Firestore;
  refs: HouseholdRefs;
  memberId: MemberId;
  now: () => Date;
  sync: Sync;
  aliases: Aliases;
}

type ListName = Parameters<HouseholdRefs['list']>[0];

/** More voids than 19 in one batch are refused, as the rules look up the claim of each. */
const BATCH = 10;
/** How often other devices may get in between before a restore gives up. */
const MAX_TRIES = 3;

const batches = <T>(items: readonly T[]): T[][] =>
  Array.from({ length: Math.ceil(items.length / BATCH) }, (_, i) =>
    items.slice(i * BATCH, (i + 1) * BATCH),
  );

const online = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (!isOffline(error)) throw error;
    throw new Error('A backup needs a connection, as this device may not have every year.', {
      cause: error,
    });
  }
};

export function createBackup({ db, refs, memberId, now, sync, aliases }: BackupOptions) {
  async function read<T>(name: ListName, decode: Decode<T>): Promise<T[]> {
    const { docs } = await getDocsFromServer(refs.list(name));
    return docs.map((each) => decode(each.id, each.data()));
  }
  const readLedger = () => read('ledger', readEvent);

  async function exportBackup(): Promise<HouseholdBackup> {
    const [
      settings,
      members,
      cards,
      ledger,
      vouchers,
      offers,
      diningSpots,
      enrollments,
      phrases,
      preferences,
    ] = await online(() =>
      Promise.all([
        getDocFromServer(refs.settings),
        read<HouseholdData['members'][number]>('members', readItem),
        read('cards', readCard),
        readLedger(),
        read<HouseholdData['vouchers'][number]>('vouchers', readItem),
        read<HouseholdData['offers'][number]>('offers', readItem),
        read<HouseholdData['diningSpots'][number]>('diningSpots', readItem),
        read<HouseholdData['enrollments'][number]>('enrollments', readItem),
        getDocFromServer(refs.aliases),
        read('preferences', readPreferences),
      ]),
    );
    const own = settings.data();
    if (!own) throw new Error('This household has no settings yet.');
    return {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: now().toISOString(),
      data: {
        settings: readSettings(settings.id, own),
        members,
        cards,
        ledger,
        vouchers,
        offers,
        diningSpots,
        enrollments,
        aliases: readAliases(phrases.data()),
        preferences,
      },
    };
  }

  const writeAll = async (items: readonly { ref: DocumentReference; data: object }[]) => {
    for (const some of batches(items)) {
      await sync.send(() => {
        const batch = writeBatch(db);
        for (const { ref, data } of some) batch.set(ref, data);
        return batch.commit();
      });
    }
  };

  /** Adds the events that the ledger doesn't have, and says how many. */
  async function addEvents(from: readonly LedgerEvent[]): Promise<number> {
    let added = 0;
    for (let attempt = 1; ; attempt++) {
      const { claims, voids } = missingEvents(await online(readLedger), from, memberId);
      try {
        for (const some of [...batches(claims), ...batches(voids)]) {
          await writeAll(
            some.map((event) => ({
              ref: doc(refs.list('ledger'), event.eventId),
              data: eventToStored(event),
            })),
          );
          added += some.length;
        }
        return added;
      } catch (error) {
        // Another device may have added one of them: look again at what is missing.
        if (!isRefusal(error) || attempt === MAX_TRIES) throw error;
      }
    }
  }

  async function restoreBackup(backup: HouseholdBackup): Promise<RestoreResult> {
    if (backup.schemaVersion !== SCHEMA_VERSION)
      throw new Error(`This backup has version ${backup.schemaVersion}, not ${SCHEMA_VERSION}.`);
    const from = copy(backup.data);
    const eventsAdded = await addEvents(from.ledger);
    // Again, as late as possible: the counters are worked out from everything that was logged here.
    const ledger = await online(readLedger);
    const own = from.preferences.filter((preferences) => preferences.id === memberId);
    const lists: [ListName, { id: string }[]][] = [
      ['cards', from.cards.map((card) => restoredSpend(card, from.ledger, ledger))],
      ['members', from.members],
      ['vouchers', from.vouchers],
      ['offers', from.offers],
      ['diningSpots', from.diningSpots],
      ['enrollments', from.enrollments],
      ['preferences', own],
    ];
    for (const [name, items] of lists)
      await writeAll(
        items.map((item) => ({ ref: doc(refs.list(name), item.id), data: toStored(item) })),
      );
    // The backup may be another household's; this one keeps its identity.
    await sync.send(() => setDoc(refs.settings, toStored(from.settings)));
    await aliases.restore(from.aliases);
    return {
      eventsAdded,
      itemsWritten: lists.reduce((sum, [, items]) => sum + items.length, 1 + from.aliases.length),
    };
  }

  return {
    exportBackup,
    restoreBackup: (backup: HouseholdBackup) => sync.hold(restoreBackup(backup)),
  };
}

/** What a backup adds to a ledger, as the rules take it: as the member's own, and each void as its claim says. */
export function missingEvents(
  stored: readonly LedgerEvent[],
  from: readonly LedgerEvent[],
  memberId: MemberId,
): { claims: ClaimEvent[]; voids: VoidEvent[] } {
  const known = new Set(stored.map((event) => event.eventId));
  const claims = new Map<string, ClaimEvent>();
  for (const event of stored) if (event.type === 'claim') claims.set(event.eventId, event);
  const missing: { claims: ClaimEvent[]; voids: VoidEvent[] } = { claims: [], voids: [] };
  for (const event of from) {
    if (event.type !== 'claim' || known.has(event.eventId)) continue;
    known.add(event.eventId);
    const claim = asRestoredBy(memberId, event);
    claims.set(claim.eventId, claim);
    missing.claims.push(claim);
  }
  for (const event of from) {
    if (event.type !== 'void') continue;
    const claim = claims.get(event.voidsEventId);
    if (!claim || known.has(voidIdOf(claim))) continue;
    known.add(voidIdOf(claim));
    const { memberId: _, ...rest } = asRestoredBy(memberId, event);
    missing.voids.push({
      ...rest,
      eventId: voidIdOf(claim),
      cardInstanceId: claim.cardInstanceId,
      benefitId: claim.benefitId,
      ...(claim.memberId !== undefined && { memberId: claim.memberId }),
      periodKey: claim.periodKey,
      claimedOn: claim.claimedOn,
    });
  }
  return missing;
}

/** `updatedAt` stays, since `spendToReverse` compares it with the time a counter was set. */
function asRestoredBy<T extends LedgerEvent>(memberId: MemberId, event: T): T {
  const { originalUpdatedBy, ...rest } = event;
  const author = originalUpdatedBy ?? event.updatedBy;
  return {
    ...rest,
    updatedBy: memberId,
    ...(author !== memberId && { originalUpdatedBy: author }),
  } as T;
}
