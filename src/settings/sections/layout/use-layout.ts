import { useSyncExternalStore } from 'react';
import { usePreferences, useRepository } from '../../../data/hooks.ts';
import type { HouseholdRepository } from '../../../data/repository.ts';
import { DEFAULT_LAYOUT, type LayoutConfig } from '../../../shared/domain/index.ts';
import { useToast } from '../../../ui/index.ts';

/** What one member's preferences have on the way to storage. It outlives the screen, as a save can. */
interface Pending {
  /** The layout as tapped, while its save is on the way. */
  draft: LayoutConfig | undefined;
  /** Which save is the latest: only its answer counts, since it holds every change before it. */
  save: number;
  listeners: Set<() => void>;
}

const pendingSaves = new WeakMap<HouseholdRepository['preferences'], Pending>();

function pendingFor(preferences: HouseholdRepository['preferences']): Pending {
  let pending = pendingSaves.get(preferences);
  if (!pending) {
    pending = { draft: undefined, save: 0, listeners: new Set() };
    pendingSaves.set(preferences, pending);
  }
  return pending;
}

/** Numbers a new save, which now has the say. */
const nextSave = (pending: Pending): number => ++pending.save;

function settle(pending: Pending, draft: LayoutConfig | undefined): void {
  pending.draft = draft;
  for (const listener of [...pending.listeners]) listener();
}

/** The same fallback as the tabs on screen use. */
const shown = (saved: LayoutConfig | undefined): LayoutConfig =>
  saved && saved.tabs.length > 0 ? saved : DEFAULT_LAYOUT;

export type Change = (layout: LayoutConfig) => LayoutConfig;

export interface LayoutEditing {
  status: 'loading' | 'ready' | 'error';
  layout: LayoutConfig;
  /** Saves a change to the latest layout. `false` when it changes nothing. */
  edit: (change: Change, onRefused?: () => void) => boolean;
  /** Removes the saved layout, so that the member follows the default again. */
  reset: () => void;
}

/** The signed-in member's own layout, and how to change it. A refused save goes back to what is stored. */
export function useLayoutEditing(): LayoutEditing {
  const { preferences } = useRepository();
  const { value, status } = usePreferences();
  const toast = useToast();
  const pending = pendingFor(preferences);
  const draft = useSyncExternalStore(
    (listener) => {
      pending.listeners.add(listener);
      return () => pending.listeners.delete(listener);
    },
    () => pending.draft,
  );

  // Every save holds the whole layout and goes out at once, in the order tapped: none waits for the one before,
  // which offline would never answer.
  const save = (next: LayoutConfig, stored: LayoutConfig | null, onRefused?: () => void) => {
    const mine = nextSave(pending);
    settle(pending, next);
    preferences.patch({ layout: stored }).then(
      () => {
        if (mine === pending.save) settle(pending, undefined);
      },
      () => {
        if (mine !== pending.save) return;
        onRefused?.();
        settle(pending, undefined);
        toast.show({ message: 'Your layout couldn’t be saved, so it’s back to how it was.' });
      },
    );
  };

  return {
    status,
    layout: draft ?? shown(value?.layout),
    edit: (change, onRefused) => {
      // Read when tapped, not when drawn: a second tap can come before the screen is drawn again.
      const base = pending.draft ?? shown(value?.layout);
      const next = change(base);
      if (next === base) return false;
      save(next, next, onRefused);
      return true;
    },
    reset: () => {
      save(DEFAULT_LAYOUT, null);
    },
  };
}
