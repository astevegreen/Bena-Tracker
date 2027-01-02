// Whether this device's changes are saved.
import { onSnapshot, waitForPendingWrites, type DocumentReference } from 'firebase/firestore';
import type { SyncStatus } from '../repository.ts';
import type { Watchable } from '../watchable.ts';

/** How long the first connection may take before it counts as none, as long as the SDK itself waits. */
export const CONNECTING_MS = 10_000;

export interface Sync extends Watchable<SyncStatus> {
  /** Runs a write, and counts it until the server has answered. */
  send<T>(write: () => Promise<T>): Promise<T>;
  /** Counts work that has writes still to make, which the SDK can't know of, until it ends. */
  hold<T>(work: Promise<T>): Promise<T>;
  /** Resolves once nothing waits any more, with what was added meanwhile. Never without a connection. */
  settled(): Promise<void>;
}

/**
 * `settings` is a document that the app listens to anyway, so a listener more costs nothing. It says whether its value
 * comes from the server, which is how the SDK tells that the connection is up.
 */
export function createSync(settings: DocumentReference): Sync {
  const watchers = new Set<(status: SyncStatus) => void>();
  let pending = true;
  let connected: boolean | undefined;
  let last: SyncStatus | undefined;
  let newest = 0;
  let stop: (() => void) | undefined;
  const held = new Set<Promise<unknown>>();
  let begun = 0;

  const status = (): SyncStatus | undefined => {
    if (connected === false) return 'offline';
    if (pending || held.size > 0) return 'saving';
    // Nothing of ours is waiting, but nobody has answered yet.
    return connected ? 'synced' : undefined;
  };
  const tell = () => {
    const next = status();
    if (next === undefined || next === last) return;
    last = next;
    for (const watcher of [...watchers]) watcher(next);
  };

  /** Also counts what an earlier visit left behind. */
  const check = () => {
    const mine = ++newest;
    waitForPendingWrites(settings.firestore).then(
      () => {
        if (mine !== newest) return;
        pending = false;
        tell();
      },
      // The session ended.
      () => undefined,
    );
  };

  const connect = () => {
    connected = globalThis.navigator?.onLine === false ? false : undefined;
    const giveUp = setTimeout(() => {
      connected ??= false;
      tell();
    }, CONNECTING_MS);
    const unsubscribe = onSnapshot(
      settings,
      { includeMetadataChanges: true },
      ({ metadata }) => {
        // A value from the cache means "not yet" at first, and "no longer" once the server has answered.
        if (!metadata.fromCache) connected = true;
        else if (connected) connected = false;
        tell();
      },
      // Whoever shows the settings hears of it.
      () => undefined,
    );
    return () => {
      clearTimeout(giveUp);
      unsubscribe();
    };
  };

  check();
  return {
    async send(write) {
      begun++;
      const answer = write();
      pending = true;
      tell();
      check();
      return answer;
    },
    hold(work) {
      begun++;
      held.add(work);
      tell();
      const end = () => {
        held.delete(work);
        tell();
      };
      work.then(end, end);
      return work;
    },
    async settled() {
      let seen: number;
      do {
        seen = begun;
        await Promise.allSettled(held);
        await waitForPendingWrites(settings.firestore);
      } while (seen !== begun || held.size > 0);
    },
    watch(onValue) {
      // A function of its own, so that the same one can watch twice.
      const watcher = (value: SyncStatus) => onValue(value);
      if (watchers.size === 0) {
        last = undefined;
        stop = connect();
      } else if (last !== undefined) onValue(last);
      watchers.add(watcher);
      tell();
      return () => {
        if (!watchers.delete(watcher) || watchers.size > 0) return;
        stop?.();
        stop = undefined;
      };
    },
  };
}
