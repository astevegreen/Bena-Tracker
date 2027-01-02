// Firebase as the sign-in sees it, without any of it: an account, a device with a copy, and a server with a list of who
// is invited. Each test file mocks the modules with these.
import { vi } from 'vitest';
import { createDemoRepository } from '../../src/data/demo/repository.ts';
import { memoryStore } from '../../src/data/demo/storage.ts';
import { ROBIN, fixtureHousehold } from '../data/fixture.ts';

export interface FakeUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string;
  getIdToken: () => Promise<string>;
}

export const person = (over: Partial<FakeUser> = {}): FakeUser => ({
  uid: 'uid-robin',
  email: 'Robin@example.com',
  emailVerified: true,
  displayName: 'Robin Example',
  getIdToken: () => Promise.resolve('token-robin'),
  ...over,
});

const code = (name: string, text: string) =>
  Object.assign(new FakeFirebaseError(text), { code: name });
class FakeFirebaseError extends Error {
  code = '';
}
export const firebaseError = (name: string) => code(name, `Firebase: ${name}`);

const ENTRY = { householdId: 'household-1', memberId: ROBIN };

const start = () => ({
  /** What the SDK keeps between visits. */
  user: null as FakeUser | null,
  authListeners: new Set<(user: FakeUser | null) => void>(),
  /** What happens in Google's window or page: who comes back, or why nobody does. */
  google: (() => person()) as () => FakeUser,
  redirected: null as FakeUser | null,
  /** The server's list. */
  invited: new Map<string, typeof ENTRY>([['robin@example.com', ENTRY]]),
  online: true,
  storage: true,
  /** The device's copy: whose entry it knows. */
  cached: new Set<string>(),
  unsent: false,
  /** Whether the copy can be deleted: not while another tab holds on to it. */
  clears: true as boolean | Promise<boolean>,
  /** Google's page. */
  unreachable: false,
  /** What the server waits for before it answers. */
  slow: undefined as Promise<void> | undefined,
  withdrawn: null as (() => void) | null,
  options: [] as Record<string, unknown>[],
  log: [] as string[],
});

export let fake = start();
export const resetFake = () => {
  fake = start();
};

/** As another tab or the SDK itself does it. */
export const changeUser = (user: FakeUser | null) => {
  fake.user = user;
  for (const listener of [...fake.authListeners]) listener(user);
};

const noNetwork = () => Object.assign(new FakeFirebaseError('offline'), { code: 'unavailable' });

export const appModule = () => {
  let apps: { name: string }[] = [];
  return {
    FirebaseError: FakeFirebaseError,
    getApps: () => apps,
    initializeApp: (options: Record<string, unknown>, name: string) => {
      fake.options.push(options);
      const app = { name };
      apps.push(app);
      return app;
    },
    deleteApp: (app: { name: string }) => {
      apps = apps.filter((other) => other !== app);
      return Promise.resolve();
    },
  };
};

export const authModule = () => ({
  GoogleAuthProvider: class {
    setCustomParameters() {
      return this;
    }
  },
  browserLocalPersistence: 'local',
  indexedDBLocalPersistence: 'indexed',
  browserPopupRedirectResolver: 'resolver',
  initializeAuth: () => ({
    authStateReady: () => Promise.resolve(),
    get currentUser() {
      return fake.user;
    },
  }),
  signInWithPopup: async () => {
    fake.log.push('popup');
    fake.user = await Promise.resolve().then(fake.google);
  },
  signInWithRedirect: () => {
    fake.log.push('redirect');
    // Only to see whether it fails on the way.
    if (fake.unreachable) return Promise.reject(firebaseError('auth/network-request-failed'));
    return new Promise(() => undefined);
  },
  getRedirectResult: () => {
    fake.user = fake.redirected ?? fake.user;
    return Promise.resolve(fake.redirected && { user: fake.redirected });
  },
  onAuthStateChanged: (_: unknown, listener: (user: FakeUser | null) => void) => {
    fake.authListeners.add(listener);
    listener(fake.user);
    return () => fake.authListeners.delete(listener);
  },
  signOut: () => {
    fake.log.push('signed out');
    changeUser(null);
    return Promise.resolve();
  },
});

export const storeModule = () => ({
  storageWorks: () => Promise.resolve(fake.storage),
  openStore: async (_: unknown, copy: 'use' | 'empty' | 'ignore' = 'use') => {
    const cleared = copy === 'empty' && (await fake.clears);
    if (cleared) fake.cached.clear();
    fake.log.push({ use: 'opened', empty: 'opened empty', ignore: 'opened in memory' }[copy]);
    const kept = copy === 'use' || cleared;
    return { db: { kept }, stale: !kept };
  },
  withoutCopy: (_: unknown, ask: (db: { kept: boolean }) => unknown) => ask({ kept: false }),
  clearStore: async () => {
    if (!(await fake.clears)) return false;
    fake.log.push('cleared');
    fake.cached.clear();
    return true;
  },
});

export const accessModule = () => ({
  readAccess: async (db: { kept: boolean }, address: string, from: 'server' | 'cache') => {
    const id = address.toLowerCase();
    if (from === 'cache') {
      if (db.kept && fake.cached.has(id)) return ENTRY;
      throw noNetwork();
    }
    await fake.slow;
    if (!fake.online) throw noNetwork();
    if (db.kept) fake.cached.add(id);
    return fake.invited.get(id) ?? null;
  },
  watchAccess: (
    db: { kept: boolean },
    address: string,
    _access: unknown,
    onWithdrawn: () => void,
  ) => {
    if (db.kept) fake.cached.add(address);
    fake.withdrawn = onWithdrawn;
    return { check: () => undefined, stop: () => (fake.withdrawn = null) };
  },
});

export const firstUseModule = () => ({
  prepareHousehold: () => {
    fake.log.push('prepared');
    return Promise.resolve();
  },
});

export const repositoryModule = () => ({
  createFirestoreRepository: () => {
    const repository = createDemoRepository({
      seed: () => ({ data: fixtureHousehold(), memberId: ROBIN, diningSearches: [] }),
      store: memoryStore(),
    });
    return {
      ...repository,
      settled: () => (fake.unsent ? new Promise(() => undefined) : Promise.resolve()),
      close: () => {
        fake.log.push('closed');
        return repository.close();
      },
    };
  },
});

/** Web Locks as far as the app uses them: jsdom has none. */
export const fakeLocks = () => {
  let shared = 0;
  return {
    request: async (_: string, ...rest: unknown[]) => {
      const [{ mode, ifAvailable }, work] = rest as [
        { mode?: string; ifAvailable?: boolean },
        (lock: object | null) => Promise<unknown>,
      ];
      if (mode !== 'shared') return work(ifAvailable && shared > 0 ? null : {});
      shared++;
      try {
        return await work({});
      } finally {
        shared--;
      }
    },
  };
};

/** The Worker's answer with the project, or another one. */
export const answerConfig = (answer: () => Response | Promise<Response>) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer());
export const PROJECT = {
  apiKey: 'key-1',
  projectId: 'example-project',
  appId: 'app-1',
  authDomain: 'x',
};
