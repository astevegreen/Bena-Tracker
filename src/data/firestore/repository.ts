// The household repository on Firestore. docs/firestore-layout.md says what each operation writes, and why.
import { setDoc, terminate, updateDoc, type Firestore } from 'firebase/firestore';
import type {
  DiningSpot,
  Enrollment,
  Member,
  MemberPreferences,
  PersonalDiningSearch,
  TargetedOffer,
  Voucher,
} from '../../shared/domain/index.ts';
import type { HouseholdRepository } from '../repository.ts';
import type { Access } from './access.ts';
import { createAliases } from './aliases.ts';
import { createBackup } from './backup.ts';
import { createCards, createCollection } from './collections.ts';
import { patchEntries, readPreferences, readSettings } from './documents.ts';
import { createLedger } from './ledger.ts';
import { liveDocument, type LiveOptions } from './live.ts';
import { diningHistory, householdRefs } from './refs.ts';
import { createSync } from './sync.ts';

export interface FirestoreRepositoryOptions extends Partial<LiveOptions> {
  /** Signed in as a person whose allowlist entry is `access`. The repository ends it in `close`. */
  db: Firestore;
  /** The account, which has the person's own restaurant searches. */
  uid: string;
  access: Access;
  now?: () => Date;
}

export interface FirestoreRepository extends HouseholdRepository {
  /** Resolves once the server has answered everything that was entered on this device, and never without a connection. */
  settled(): Promise<void>;
}

export function createFirestoreRepository(
  options: FirestoreRepositoryOptions,
): FirestoreRepository {
  const { db, uid, access, now = () => new Date(), onDenied = () => undefined } = options;
  const { householdId, memberId } = access;
  const refs = householdRefs(db, householdId);
  const live: LiveOptions = { onDenied };
  const sync = createSync(refs.settings);
  const { cards, mirror } = createCards(refs.list('cards'), sync, live, now);
  const aliases = createAliases(refs.aliases, sync, live);
  const ownPreferences = refs.preferences(memberId);
  const list = <T extends { id: string }>(name: Parameters<typeof refs.list>[0]) =>
    createCollection<T>(refs.list(name), sync, live);

  return {
    householdId,
    memberId,
    settings: {
      ...liveDocument(
        refs.settings,
        (snapshot) => {
          const data = snapshot.data();
          return data && readSettings(snapshot.id, data);
        },
        live,
      ),
      patch(patch) {
        const changes = patchEntries(patch);
        if (changes.length === 0) return Promise.resolve();
        return sync.send(() => updateDoc(refs.settings, Object.fromEntries(changes)));
      },
    },
    members: list<Member>('members'),
    cards,
    ledger: createLedger({
      events: refs.list('ledger'),
      cards: refs.list('cards'),
      mirror,
      memberId,
      now,
      sync,
      live,
    }),
    vouchers: list<Voucher>('vouchers'),
    offers: list<TargetedOffer>('offers'),
    diningSpots: list<DiningSpot>('diningSpots'),
    enrollments: list<Enrollment>('enrollments'),
    aliases,
    preferences: {
      ...liveDocument(
        ownPreferences,
        // No document means that nothing was changed yet.
        (snapshot): MemberPreferences => readPreferences(memberId, snapshot.data() ?? {}),
        live,
      ),
      patch(patch) {
        const changes = patchEntries(patch);
        if (changes.length === 0) return Promise.resolve();
        return sync.send(() =>
          setDoc(ownPreferences, Object.fromEntries(changes), {
            mergeFields: changes.map(([key]) => key),
          }),
        );
      },
    },
    diningSearches: createCollection<PersonalDiningSearch>(diningHistory(db, uid), sync, live),
    sync: { watch: sync.watch },
    settled: sync.settled,
    ...createBackup({ db, refs, memberId, now, sync, aliases }),
    async close() {
      mirror.stop();
      await terminate(db);
    },
  };
}
