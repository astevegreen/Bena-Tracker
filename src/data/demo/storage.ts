// Where the demo household is kept between visits: one text.
import type { Unsubscribe } from '../watchable.ts';

/** Any method but `subscribe` may throw, as a full or blocked browser storage does. The repository copes. */
export interface DemoStore {
  read(): string | null;
  write(text: string): void;
  clear(): void;
  /** Calls back when another user of the same store may have changed it. It may also call back for an own write. */
  subscribe(onChange: () => void): Unsubscribe;
}

export function localStorageStore(key: string): DemoStore {
  return {
    read: () => window.localStorage.getItem(key),
    write: (text) => {
      window.localStorage.setItem(key, text);
    },
    clear: () => {
      window.localStorage.removeItem(key);
    },
    subscribe(onChange) {
      if (typeof window === 'undefined') return () => undefined;
      // Browsers send this to the other tabs only. The key is null when a tab cleared everything.
      const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) onChange();
      };
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener('storage', onStorage);
      };
    },
  };
}

export function memoryStore(initial: string | null = null): DemoStore {
  let text = initial;
  const listeners = new Set<() => void>();
  const set = (next: string | null) => {
    text = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    read: () => text,
    write: set,
    clear: () => {
      set(null);
    },
    subscribe(onChange) {
      // Wrapped, so one callback that subscribes twice counts twice.
      const listener = () => {
        onChange();
      };
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
