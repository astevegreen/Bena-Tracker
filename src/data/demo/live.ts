// Watchables over one immutable state.
import type { Watchable } from '../watchable.ts';

export interface Hub<S> {
  /** `derive(part(state))`, worked out again only when the part is another object. Call it once per question. */
  live<P, T>(part: (state: S) => P, derive: (part: P) => T): Watchable<T>;
  /** Tells every watcher whose value is no longer the one it got. */
  notify(): void;
  close(): void;
}

export function createHub<S>(read: () => S): Hub<S> {
  const watchers = new Set<() => void>();
  return {
    live<P, T>(part: (state: S) => P, derive: (part: P) => T): Watchable<T> {
      let memo: { from: P; value: T } | undefined;
      const current = (): T => {
        const from = part(read());
        if (!memo || memo.from !== from) {
          const value = derive(from);
          memo = { from, value: memo && same(memo.value, value) ? memo.value : value };
        }
        return memo.value;
      };
      return {
        watch(onValue) {
          let last: { value: T } | undefined;
          let active = true;
          let busy = false;
          // A watcher may write while it is being told. The newest value is read each time, so a nested round leaves
          // the outer one nothing old to hand out, and the writing watcher hears of its change after it returns.
          const deliver = () => {
            if (busy) return;
            busy = true;
            while (active) {
              const value = current();
              if (last && last.value === value) break;
              last = { value };
              try {
                onValue(value);
              } catch (error) {
                // Reported as an uncaught error, without stopping the other watchers or the write.
                queueMicrotask(() => {
                  throw error;
                });
              }
            }
            busy = false;
          };
          watchers.add(deliver);
          deliver();
          return () => {
            active = false;
            watchers.delete(deliver);
          };
        },
      };
    },
    notify() {
      for (const deliver of [...watchers]) deliver();
    },
    close() {
      watchers.clear();
    },
  };
}

/** The same object, or lists of the same objects. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, index) => item === b[index])
  );
}
