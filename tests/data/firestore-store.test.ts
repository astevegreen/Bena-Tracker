// The device's copy: when it is used, and what happens when it can't be deleted.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FirebaseApp } from 'firebase/app';
import type { Firestore } from 'firebase/firestore';
import {
  clearStore,
  openStore,
  storageWorks,
  withoutCopy,
} from '../../src/data/firestore/store.ts';

const sdk = vi.hoisted(() => ({
  log: [] as string[],
  clear: () => Promise.resolve(),
}));
vi.mock('firebase/firestore', () => ({
  initializeFirestore: (_: unknown, { localCache }: { localCache: string }) => {
    sdk.log.push(`open ${localCache}`);
    return { localCache };
  },
  memoryLocalCache: () => 'memory',
  memoryLruGarbageCollector: () => 'lru',
  persistentLocalCache: ({ tabManager }: { tabManager: string }) => `kept, ${tabManager}`,
  persistentMultipleTabManager: () => 'many tabs',
  terminate: () => {
    sdk.log.push('terminate');
    return Promise.resolve();
  },
  clearIndexedDbPersistence: () => {
    sdk.log.push('clear');
    return sdk.clear();
  },
}));

const KEPT = 'kept, many tabs';
const app = {} as FirebaseApp;
const db = {} as Firestore;

/** A browser whose database opens, fails or is blocked. */
const browser = (outcome: 'onsuccess' | 'onerror' | 'onblocked') => {
  vi.stubGlobal('localStorage', { setItem: () => undefined, removeItem: () => undefined });
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request: Record<string, unknown> = { error: null, result: { close: () => undefined } };
      queueMicrotask(() => (request[outcome] as () => void)());
      return request;
    },
    deleteDatabase: () => undefined,
  });
};

beforeEach(() => {
  sdk.log = [];
  sdk.clear = () => Promise.resolve();
  browser('onsuccess');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('opening', () => {
  test('keeps a copy that all tabs share', async () => {
    expect(await openStore(app)).toEqual({ db: { localCache: KEPT }, stale: false });
    expect(sdk.log).toEqual([`open ${KEPT}`]);
  });

  test('works from memory where the browser keeps nothing', async () => {
    browser('onerror');
    expect(await storageWorks()).toBe(false);
    expect(await openStore(app)).toEqual({ db: { localCache: 'memory' }, stale: false });
    browser('onblocked');
    expect(await storageWorks()).toBe(false);
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(await storageWorks()).toBe(false);
  });

  test('deletes the old copy first when asked', async () => {
    expect(await openStore(app, 'empty')).toEqual({
      db: { localCache: KEPT },
      stale: false,
    });
    expect(sdk.log).toEqual([`open ${KEPT}`, 'terminate', 'clear', `open ${KEPT}`]);
  });

  test('never uses an old copy that it could not delete, and says that it is there', async () => {
    sdk.clear = () => Promise.reject(new Error('in use'));
    expect(await openStore(app, 'empty')).toEqual({
      db: { localCache: 'memory' },
      stale: true,
    });
    browser('onerror');
    expect(await openStore(app, 'empty')).toMatchObject({ stale: true });
  });
});

test('does not look at the copy when asked to ignore it', async () => {
  expect(await openStore(app, 'ignore')).toEqual({ db: { localCache: 'memory' }, stale: true });
  expect(sdk.log).toEqual(['open memory']);
});

test('asks the server without the copy, and lets go of it whatever comes', async () => {
  expect(await withoutCopy(app, () => Promise.resolve('yes'))).toBe('yes');
  await expect(withoutCopy(app, () => Promise.reject(new Error('offline')))).rejects.toThrow();
  expect(sdk.log).toEqual(['open memory', 'terminate', 'open memory', 'terminate']);
});

describe('deleting', () => {
  test('ends the store first', async () => {
    expect(await clearStore(db)).toBe(true);
    expect(sdk.log).toEqual(['terminate', 'clear']);
  });

  test('says when it failed, and does not wait for ever for another tab', async () => {
    sdk.clear = () => Promise.reject(new Error('in use'));
    expect(await clearStore(db)).toBe(false);
    vi.useFakeTimers();
    sdk.clear = () => new Promise(() => undefined);
    const cleared = clearStore(db);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await cleared).toBe(false);
  });
});
