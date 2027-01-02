// The inbox as the app holds it: one per session, shared by the banner, the sheet and Settings.
import { useSyncExternalStore } from 'react';
import type { Session } from '../../auth/types.ts';
import { useSessionValue } from '../../data/session-context.tsx';
import { ServiceError, type Capture, type CaptureOutcome } from '../../shared/api/index.ts';

export interface InboxState {
  /** `null` until it has been read once. */
  captures: readonly Capture[] | null;
  /** Why the last reading failed; `null` after one that worked. */
  error: ServiceError | null;
  loading: boolean;
  /** How many readings have worked. What failed to leave the inbox is tried again after each. */
  reads: number;
  /** Logged without a ledger entry of its own, so this device remembers it. */
  marked: ReadonlySet<string>;
  /** Whether the sheet is asked for. */
  open: boolean;
}

export interface Inbox {
  subscribe(listener: () => void): () => void;
  snapshot(): InboxState;
  refresh(): Promise<void>;
  /** Reads again unless it was asked for in the last `ms`. */
  refreshIfOlder(ms: number): void;
  /** `false`: the server didn't take it, so it is still there. */
  resolve(id: string, outcome: CaptureOutcome): Promise<boolean>;
  mark(id: string): void;
  setOpen(open: boolean): void;
}

const MARKS_KEY = 'bena:captures-logged';
const MARKS_KEPT = 500;

const storedMarks = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MARKS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

const serviceError = (error: unknown): ServiceError =>
  error instanceof ServiceError
    ? error
    : new ServiceError('unavailable', 'The inbox can’t be read.');

function createInbox(session: Session): Inbox {
  const { captures: service } = session.service;
  // The demo starts over, so what was logged in it is forgotten with the page.
  const persists = session.kind === 'household';
  const listeners = new Set<() => void>();
  /** Left the inbox here: a reading that was already on its way may still have them. */
  const gone = new Set<string>();
  const resolving = new Map<string, Promise<boolean>>();
  let reading: Promise<void> | null = null;
  let askedAt = -Infinity;
  let state: InboxState = {
    captures: null,
    error: null,
    loading: false,
    reads: 0,
    marked: new Set(persists ? storedMarks() : []),
    open: false,
  };

  const set = (change: Partial<InboxState>) => {
    state = { ...state, ...change };
    for (const listener of [...listeners]) listener();
  };

  const refresh = (): Promise<void> => {
    if (reading) return reading;
    askedAt = Date.now();
    set({ loading: true });
    reading = service
      .list()
      .then((list) => {
        const captures = list.filter((capture) => !gone.has(capture.id));
        set({ captures, error: null, loading: false, reads: state.reads + 1 });
      })
      .catch((error: unknown) => {
        set({ error: serviceError(error), loading: false });
      })
      .finally(() => {
        reading = null;
      });
    return reading;
  };

  const leave = (id: string) => {
    gone.add(id);
    set({ captures: state.captures?.filter((capture) => capture.id !== id) ?? null });
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => state,
    refresh,
    refreshIfOlder: (ms) => {
      if (Date.now() - askedAt >= ms) void refresh();
    },
    resolve: (id, outcome) => {
      const known = resolving.get(id);
      if (known) return known;
      const done = service
        .resolve(id, outcome)
        .then(
          () => true,
          // Handled or pruned since: that is what was asked for.
          (error: unknown) => serviceError(error).code === 'not_found',
        )
        .then((left) => {
          resolving.delete(id);
          if (left) leave(id);
          return left;
        });
      resolving.set(id, done);
      return done;
    },
    mark: (id) => {
      const marked = new Set([...state.marked, id]);
      if (persists) {
        try {
          const kept = [...new Set([...storedMarks(), id])].slice(-MARKS_KEPT);
          localStorage.setItem(MARKS_KEY, JSON.stringify(kept));
        } catch {
          // Without storage it is remembered until the page closes.
        }
      }
      set({ marked });
    },
    setOpen: (open) => set({ open }),
  };
}

const inboxes = new WeakMap<Session, Inbox>();

export function inboxOf(session: Session): Inbox {
  const known = inboxes.get(session);
  if (known) return known;
  const inbox = createInbox(session);
  inboxes.set(session, inbox);
  return inbox;
}

export function useInbox(): InboxState & { inbox: Inbox } {
  const inbox = inboxOf(useSessionValue().session);
  const state = useSyncExternalStore(inbox.subscribe, inbox.snapshot);
  return { ...state, inbox };
}
