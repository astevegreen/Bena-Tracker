// The device's copy of the household: what makes the app open and work without a connection.
import type { FirebaseApp } from 'firebase/app';
import {
  clearIndexedDbPersistence,
  initializeFirestore,
  memoryLocalCache,
  memoryLruGarbageCollector,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
  type FirestoreLocalCache,
} from 'firebase/firestore';

/** Keeps what was loaded while the app is open. The default drops a list as soon as nobody listens. */
export const memoryCache = (): FirestoreLocalCache =>
  memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() });

const keptCache = (): FirestoreLocalCache =>
  persistentLocalCache({ tabManager: persistentMultipleTabManager() });

/**
 * Whether the browser keeps anything for this app, as it may not in a private window or with storage turned off. The SDK
 * needs both kinds: one for the data, the other so that tabs can find each other.
 */
export async function storageWorks(): Promise<boolean> {
  const name = 'bena:probe';
  try {
    localStorage.setItem(name, '1');
    localStorage.removeItem(name);
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => {
        request.result.close();
        indexedDB.deleteDatabase(name);
        resolve();
      };
      request.onerror = () => reject(request.error ?? new Error('IndexedDB failed.'));
      request.onblocked = () => reject(new Error('IndexedDB is blocked.'));
    });
    return true;
  } catch {
    return false;
  }
}

export interface Store {
  db: Firestore;
  /** The old copy should have been deleted and may still be there. This store doesn't use it; the next must not either. */
  stale: boolean;
}

/**
 * Without storage the app works all the same, and loads everything again next time. `empty` deletes first what the
 * device has. When that can't be done, as while another tab uses it, this works from memory and leaves it `stale`.
 */
export async function openStore(
  app: FirebaseApp,
  { empty = false }: { empty?: boolean | undefined } = {},
): Promise<Store> {
  const inMemory = () => initializeFirestore(app, { localCache: memoryCache() });
  if (!(await storageWorks())) return { db: inMemory(), stale: empty };
  const kept = () => initializeFirestore(app, { localCache: keptCache() });
  if (!empty || (await clearStore(kept()))) return { db: kept(), stale: false };
  return { db: inMemory(), stale: true };
}

/** How long another tab may hold on to the copy before this gives up. */
const CLEAR_MS = 5_000;

/** Ends the store and deletes the device's copy. `false`: it is still there, so try again at the next start. */
export async function clearStore(db: Firestore): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), CLEAR_MS);
  });
  const clear = async () => {
    await terminate(db);
    await clearIndexedDbPersistence(db);
    return true;
  };
  try {
    return await Promise.race([clear().catch(() => false), late]);
  } finally {
    clearTimeout(timer);
  }
}
