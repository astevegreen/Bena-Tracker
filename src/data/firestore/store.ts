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
  /** An old copy may still be there that should be deleted. This store doesn't use it; the next must not either. */
  stale: boolean;
}

const inMemory = (app: FirebaseApp) => initializeFirestore(app, { localCache: memoryCache() });

/**
 * Without storage the app works all the same, and loads everything again next time. `empty` deletes first what the
 * device has. When that can't be done, as while another tab uses it, this works from memory and leaves it `stale`.
 * `ignore` works from memory and doesn't even try.
 */
export async function openStore(
  app: FirebaseApp,
  copy: 'use' | 'empty' | 'ignore' = 'use',
): Promise<Store> {
  if (copy === 'ignore' || !(await storageWorks()))
    return { db: inMemory(app), stale: copy !== 'use' };
  const kept = () => initializeFirestore(app, { localCache: keptCache() });
  if (copy === 'use' || (await clearStore(kept()))) return { db: kept(), stale: false };
  return { db: inMemory(app), stale: true };
}

/** For questions to the server before anyone may use or change what the device has. */
export async function withoutCopy<T>(
  app: FirebaseApp,
  ask: (db: Firestore) => Promise<T>,
): Promise<T> {
  const db = inMemory(app);
  try {
    return await ask(db);
  } finally {
    await terminate(db);
  }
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
