// Turns a `Watchable` into React state. All components that read the same one share a single subscription, so eleven
// widgets that need the cards cost one listener.
import { useSyncExternalStore } from 'react';
import type { Unsubscribe, Watchable } from './watchable.ts';

export type Live<T> =
  | { status: 'loading'; value?: undefined }
  | { status: 'ready'; value: T }
  | { status: 'error'; error: Error; value?: undefined };

/** A subscription stays open this long after its last reader leaves, so changing tabs doesn't load again. */
export const LINGER_MS = 30_000;

const LOADING: Live<never> = { status: 'loading' };

class SharedSubscription<T> {
  #source: Watchable<T>;
  #snapshot: Live<T> = LOADING;
  #listeners = new Set<() => void>();
  #stop: Unsubscribe | null = null;
  #linger: ReturnType<typeof setTimeout> | undefined;

  constructor(source: Watchable<T>) {
    this.#source = source;
  }

  snapshot = (): Live<T> => this.#snapshot;

  subscribe = (listener: () => void): Unsubscribe => {
    clearTimeout(this.#linger);
    this.#listeners.add(listener);
    // After an error the source sends nothing more, so a new reader starts again.
    if (this.#snapshot.status === 'error') this.#end();
    if (!this.#stop) this.#start();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) {
        this.#linger = setTimeout(() => {
          this.#end();
        }, LINGER_MS);
      }
    };
  };

  #start(): void {
    let active = true;
    const stop = this.#source.watch(
      (value) => {
        if (active) this.#set({ status: 'ready', value });
      },
      (error) => {
        if (active) this.#set({ status: 'error', error });
      },
    );
    this.#stop = () => {
      active = false;
      stop();
    };
  }

  #end(): void {
    this.#stop?.();
    this.#stop = null;
  }

  #set(next: Live<T>): void {
    this.#snapshot = next;
    for (const listener of [...this.#listeners]) listener();
  }
}

const shared = new WeakMap<Watchable<unknown>, SharedSubscription<unknown>>();

function share<T>(source: Watchable<T>): SharedSubscription<T> {
  let entry = shared.get(source) as SharedSubscription<T> | undefined;
  if (!entry) {
    entry = new SharedSubscription(source);
    shared.set(source, entry as SharedSubscription<unknown>);
  }
  return entry;
}

/** The current value of a watchable, kept up to date. The watchable must be a stable object. */
export function useLive<T>(source: Watchable<T>): Live<T> {
  const entry = share(source);
  return useSyncExternalStore(entry.subscribe, entry.snapshot);
}
