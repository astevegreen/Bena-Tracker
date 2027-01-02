// The inbox as the app holds it: one per session, shared by the banner, the sheet and Settings.
import { useSyncExternalStore } from 'react';
import type { Session } from '../../auth/types.ts';
import { useSessionValue } from '../../data/session-context.tsx';
import { ServiceError, type Capture, type CaptureOutcome } from '../../shared/api/index.ts';
import { changed, dropOldMarks, marksKey, readMarks, storeMark, type Marks } from './marks.ts';

export interface InboxState {
  /** `null` until it has been read once. */
  captures: readonly Capture[] | null;
  /** Why the last reading failed; `null` after one that worked. */
  error: ServiceError | null;
  loading: boolean;
  /** How many readings have worked. What failed to leave the inbox is tried again after each. */
  reads: number;
  /** Logged without a ledger entry of its own, so this device remembers it. */
  marks: Marks;
  /** Logged since the app was opened, and not answered yet. */
  writing: ReadonlySet<string>;
  /** Claims that the server has. */
  confirmed: ReadonlySet<string>;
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
  /**
   * It was logged here, and `saved` is the server's answer. Until then it can't be logged again. After a refusal it
   * waits as before. `as`: a claim has the capture's id, and spend has none, so that is remembered here.
   */
  wrote(id: string, saved: Promise<void>, as: 'claim' | 'spend'): void;
  /** The server has the claims of these. */
  confirm(ids: readonly string[]): void;
  /** Another tab of this device may have changed the marks. */
  storageChanged(key: string | null): void;
  setOpen(open: boolean): void;
}

const serviceError = (error: unknown): ServiceError =>
  error instanceof ServiceError
    ? error
    : new ServiceError('unavailable', 'The inbox can’t be read.');

function createInbox(session: Session): Inbox {
  const { captures: service } = session.service;
  // The demo starts over, so what was logged in it is forgotten with the page.
  const persists = session.kind === 'household';
  const key = marksKey(session.repository);
  if (persists) dropOldMarks();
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
    marks: persists ? readMarks(key) : new Map(),
    writing: new Set(),
    confirmed: new Set(),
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

  const mark = (id: string, saved: boolean | null) => {
    if (persists) storeMark(key, id, saved);
    set({ marks: changed(state.marks, id, saved) });
  };

  const confirm = (ids: readonly string[]) => {
    if (ids.some((id) => !state.confirmed.has(id)))
      set({ confirmed: new Set([...state.confirmed, ...ids]) });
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
    wrote: (id, saved, as) => {
      set({ writing: new Set([...state.writing, id]) });
      if (as === 'spend') mark(id, false);
      const answered = () =>
        set({ writing: new Set([...state.writing].filter((other) => other !== id)) });
      saved.then(
        () => {
          // First the answer: in between it would look as if nobody knew.
          if (as === 'spend') mark(id, true);
          else confirm([id]);
          answered();
        },
        () => {
          if (as === 'spend') mark(id, null);
          answered();
        },
      );
    },
    confirm,
    storageChanged: (changedKey) => {
      if (!persists || (changedKey !== null && changedKey !== key)) return;
      // What this tab is still writing stays, whatever the store could take.
      const own = [...state.marks].filter(([id]) => state.writing.has(id));
      set({ marks: new Map([...readMarks(key), ...own]) });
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
