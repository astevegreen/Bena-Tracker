// The real adapter on the local emulator, through the real rules. Each household has a database of its own (the emulator
// makes one for every project id), since some tests need two at once, and both call themselves `household-1`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import * as lite from 'firebase/firestore/lite';
import type { Access } from '../../src/data/firestore/access.ts';
import { eventToStored, toStored } from '../../src/data/firestore/documents.ts';
import { createFirestoreRepository } from '../../src/data/firestore/repository.ts';
import { memoryCache } from '../../src/data/firestore/store.ts';
import type { HouseholdRepository } from '../../src/data/repository.ts';
import type { HouseholdData, MemberId } from '../../src/shared/domain/index.ts';
import { JAMIE, NOW, ROBIN } from '../data/fixture.ts';

// The SDK logs every refusal, and here many are meant to happen.
setLogLevel('silent');
lite.setLogLevel('silent');

const RULES = path.join(import.meta.dirname, '..', '..', 'firestore.rules');
const [HOST = '', PORT = ''] = (process.env.FIRESTORE_EMULATOR_HOST ?? '').split(':');

export const addressOf = (memberId: MemberId) => `${memberId}@example.com`;

export interface Device {
  db: Firestore;
  access: Access;
  repository: HouseholdRepository;
  /** How often one of its listeners was refused. */
  denials: () => number;
}

export interface Household {
  id: string;
  /** Past the rules, as the Firebase console. Paths are from the root. */
  admin: {
    set(at: string, data: lite.DocumentData): Promise<void>;
    remove(at: string): Promise<void>;
    read(at: string): Promise<lite.DocumentData | undefined>;
  };
  /** A signed-in client without a repository. */
  client(memberId: MemberId): Firestore;
  /** A device of this member, with its cards loaded. */
  device(memberId: MemberId, clock?: () => Date): Promise<Device>;
  destroy(): Promise<void>;
}

/** What `docs/firestore-layout.md` makes of a household. */
function documentsOf(data: HouseholdData): [string, lite.DocumentData][] {
  const home = `households/${data.settings.id}`;
  const list = (name: string, items: { id: string }[]) =>
    items.map((item): [string, lite.DocumentData] => [
      `${home}/${name}/${item.id}`,
      toStored(item),
    ]);
  const phrases = (source: 'ai' | 'member') =>
    Object.fromEntries(
      data.aliases.flatMap(({ id, source: from, ...entry }) =>
        from === source ? [[id, entry]] : [],
      ),
    ) as lite.DocumentData;
  return [
    [home, toStored(data.settings)],
    ...data.ledger.map((event): [string, lite.DocumentData] => [
      `${home}/ledger/${event.eventId}`,
      eventToStored(event),
    ]),
    ...list('members', data.members),
    ...list('cards', data.cards),
    ...list('vouchers', data.vouchers),
    ...list('offers', data.offers),
    ...list('diningSpots', data.diningSpots),
    ...list('enrollments', data.enrollments),
    ...list('preferences', data.preferences),
    ...(data.aliases.length > 0
      ? [
          [`${home}/aliases/all`, { ai: phrases('ai'), member: phrases('member') }] as [
            string,
            lite.DocumentData,
          ],
        ]
      : []),
  ];
}

/** Without `seed`, only the two invitations are there, as before anybody's first sign-in. */
export async function openHousehold(seed?: HouseholdData): Promise<Household> {
  if (!HOST) throw new Error('The Firestore emulator is not running: use `pnpm test:rules`.');
  const id = seed?.settings.id ?? 'household-1';
  const projectId = `demo-bena-${crypto.randomUUID().slice(0, 8)}`;
  const env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync(RULES, 'utf8') },
  });
  const adminApp = initializeApp({ projectId }, `${projectId}-admin`);
  const apps = [adminApp];
  const admin = lite.getFirestore(adminApp);
  lite.connectFirestoreEmulator(admin, HOST, Number(PORT), { mockUserToken: 'owner' });
  const write = (at: string, data: lite.DocumentData) => lite.setDoc(lite.doc(admin, at), data);
  await Promise.all([
    ...[ROBIN, JAMIE].map((memberId) =>
      write(`allowlist/${addressOf(memberId)}`, { householdId: id, memberId }),
    ),
    ...(seed ? documentsOf(seed) : []).map(([at, data]) => write(at, data)),
  ]);

  const client = (memberId: MemberId) => {
    const app = initializeApp({ projectId }, `${projectId}-${apps.length}`);
    apps.push(app);
    const db = initializeFirestore(app, { localCache: memoryCache() });
    connectFirestoreEmulator(db, HOST, Number(PORT), {
      mockUserToken: { sub: `uid-${memberId}`, email: addressOf(memberId), email_verified: true },
    });
    return db;
  };
  return {
    id,
    admin: {
      set: write,
      remove: (at) => lite.deleteDoc(lite.doc(admin, at)),
      read: async (at) => (await lite.getDoc(lite.doc(admin, at))).data(),
    },
    client,
    async device(memberId, clock = () => new Date(NOW)) {
      const db = client(memberId);
      const access = { householdId: id, memberId };
      let denials = 0;
      const repository = createFirestoreRepository({
        db,
        uid: `uid-${memberId}`,
        access,
        now: clock,
        onDenied: () => denials++,
      });
      // Without a limit of its own: the emulator's first answer can take seconds.
      await new Promise<void>((resolve, reject) => {
        repository.cards.watch(() => resolve(), reject);
      });
      return { db, access, repository, denials: () => denials };
    },
    async destroy() {
      await Promise.all(apps.map((app) => deleteApp(app)));
      await env.cleanup();
    },
  };
}
