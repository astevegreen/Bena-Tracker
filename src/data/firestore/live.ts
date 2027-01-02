// Firestore's listeners as `Watchable`s.
import {
  onSnapshot,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
} from 'firebase/firestore';
import type { Watchable } from '../watchable.ts';
import type { Decode } from './documents.ts';
import { isDenied } from './errors.ts';

export interface LiveOptions {
  /** A listener was refused. One refusal is no proof that access is gone: whoever hears this asks. */
  onDenied: () => void;
}

const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

export function liveQuery<T>(
  query: Query,
  decode: Decode<T>,
  { onDenied, onStored }: LiveOptions & { onStored?: (item: T) => void },
): Watchable<readonly T[]> {
  return {
    watch(onValue, onError) {
      // Only what changed is read again, so the others stay the same objects.
      const items = new Map<string, T>();
      return listen(onDenied, onError, (fail) =>
        onSnapshot(
          query,
          (snapshot) => {
            for (const { type, doc } of snapshot.docChanges()) {
              if (type === 'removed') {
                items.delete(doc.id);
                continue;
              }
              const item = decode(doc.id, doc.data());
              items.set(doc.id, item);
              if (!doc.metadata.hasPendingWrites) onStored?.(item);
            }
            onValue([...items.values()]);
          },
          fail,
        ),
      );
    },
  };
}

/** `read` gives `undefined` for what should not be shown, as when the document isn't there yet. */
export function liveDocument<T>(
  ref: DocumentReference,
  read: (snapshot: DocumentSnapshot) => T | undefined,
  { onDenied }: LiveOptions,
): Watchable<T> {
  return {
    watch: (onValue, onError) =>
      listen(onDenied, onError, (fail) =>
        onSnapshot(
          ref,
          (snapshot) => {
            const value = read(snapshot);
            if (value !== undefined) onValue(value);
          },
          fail,
        ),
      ),
  };
}

function listen(
  onDenied: () => void,
  onError: ((error: Error) => void) | undefined,
  start: (fail: (error: Error) => void) => () => void,
): () => void {
  try {
    return start((error) => {
      if (isDenied(error)) onDenied();
      onError?.(error);
    });
  } catch (error) {
    // The session has ended and its store is closed.
    onError?.(asError(error));
    return () => undefined;
  }
}
