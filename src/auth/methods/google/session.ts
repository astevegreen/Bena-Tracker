// A signed-in person's session, and the ways it can end.
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { waitForPendingWrites, type Firestore } from 'firebase/firestore';
import { watchAccess, type Access } from '../../../data/firestore/access.ts';
import { createFirestoreRepository } from '../../../data/firestore/repository.ts';
import { clearStore } from '../../../data/firestore/store.ts';
import { createHttpService } from '../../../data/http/service.ts';
import type { Session } from '../../types.ts';
import type { ProjectConfig } from './config.ts';
import { disconnect, type Connection } from './firebase.ts';
import { writeMarker } from './marker.ts';

export interface SessionParts extends Connection {
  db: Firestore;
  user: User;
  email: string;
  access: Access;
  config: ProjectConfig;
}

/** How long signing out waits for entries on their way, with a connection and without one. */
const SENDING_MS = { online: 4_000, offline: 500 };

const UNSENT =
  'Some of your latest entries haven’t been sent yet, and signing out now deletes them. ' +
  'To keep them, stay signed in until you have a connection. Sign out anyway?';

/** All tabs of this app hear it, except the one that says it. */
const CHANNEL = 'bena:google';

export function openSession(parts: SessionParts): Session {
  const { auth, db, user, email, access, config } = parts;
  const endListeners = new Set<() => void>();
  let ended = false;
  let released: Promise<void> | undefined;

  const repository = createFirestoreRepository({
    db,
    uid: user.uid,
    access,
    onDenied: () => watch.check(),
  });
  const watch = watchAccess(db, email, access, () => void leave().then(tellEnded, tellEnded));
  // Another account, or none: Google ended it, or another tab did and its message is still to come. Entries that were
  // not sent stay on the device for the same person's next sign-in.
  const stopAuth = onAuthStateChanged(auth, (now) => {
    if (now?.uid !== user.uid) void release().then(tellEnded);
  });
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
  if (channel) channel.onmessage = () => void release().then(tellEnded);

  /** Lets go of everything. The person stays signed in. */
  const close = async () => {
    watch.stop();
    stopAuth();
    channel?.close();
    await repository.close().catch(() => undefined);
  };
  const release = () => (released ??= close().then(() => disconnect(parts)));

  /** Signs out everywhere on this device and deletes its copy. What doesn't work now is done at the next start. */
  const leave = () =>
    (released ??= (async () => {
      writeMarker({ state: 'leaving', config });
      // The other tabs first: the copy can't be deleted while one has it open.
      channel?.postMessage('leave');
      await close();
      const [cleared] = await Promise.all([clearStore(db), signOut(auth)]);
      if (cleared) writeMarker(null);
    })()
      .catch((error: unknown) => {
        // The marker is still there.
        console.error('Signing out is not finished yet', error);
      })
      .then(() => disconnect(parts)));

  function tellEnded() {
    if (ended) return;
    ended = true;
    for (const listener of [...endListeners]) listener();
  }

  const allSent = async () => {
    const limit = navigator.onLine ? SENDING_MS.online : SENDING_MS.offline;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), limit);
    });
    const sent = waitForPendingWrites(db).then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([sent, late]);
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    kind: 'household',
    repository: { ...repository, close: release },
    service: createHttpService({ getIdToken: () => user.getIdToken() }),
    async signOut() {
      // Nobody else can send them: the next person on this device mustn't find them, and the server asks who wrote each.
      if (!released && !(await allSent()) && !window.confirm(UNSENT))
        throw new Error('Stayed signed in, to send the latest entries.');
      await leave();
    },
    onEnd(listener) {
      endListeners.add(listener);
      // It may have ended while the app was still loading.
      if (ended) queueMicrotask(() => endListeners.has(listener) && listener());
      return () => endListeners.delete(listener);
    },
  };
}
