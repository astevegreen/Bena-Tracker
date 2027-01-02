// Whether this device's changes are saved.
import { onSnapshot, waitForPendingWrites, type DocumentReference } from 'firebase/firestore';
import type { SyncStatus } from '../repository.ts';
import type { Watchable } from '../watchable.ts';

/** How long the first connection may take before it counts as none, as long as the SDK itself waits. */
export const CONNECTING_MS = 10_000;

export interface Sync extends Watchable<SyncStatus> {
  /** Runs a write, and counts it until the server has answered. */
  send<T>(write: () => Promise<T>): Promise<T>;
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

  const status = (): SyncStatus | undefined => {
    if (connected === false) return 'offline';
    if (pending) return 'saving';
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
      const answer = write();
      pending = true;
      tell();
      check();
      return answer;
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
