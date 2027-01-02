// A signed-in person's session, and the ways it can end.
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { watchAccess, type Access } from '../../../data/firestore/access.ts';
import { createFirestoreRepository } from '../../../data/firestore/repository.ts';
import { clearStore } from '../../../data/firestore/store.ts';
import { createHttpService } from '../../../data/http/service.ts';
import { SessionNotice, tellNobodySignedIn, type Session } from '../../types.ts';
import type { ProjectConfig } from './config.ts';
import { disconnect, type Connection } from './firebase.ts';
import { dropMarker, writeMarker } from './marker.ts';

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

const stillHere = () =>
  new SessionNotice(
    'You are still signed in. Your latest entries are sent as soon as there is a connection.',
  );
const withdrawn = () =>
  new SessionNotice(
    'This account’s access has ended, and the copy of the household on this device was deleted.',
  );
const endedByGoogle = () => new SessionNotice('Google ended your sign-in. Sign in again to go on.');

/** All tabs of this app hear it, except the one that says it. */
const CHANNEL = 'bena:google';

export function openSession(parts: SessionParts): Session {
  const { auth, db, user, email, access, config } = parts;
  const endListeners = new Set<(notice?: SessionNotice) => void>();
  let ended: { notice: SessionNotice | undefined } | undefined;
  let released: Promise<void> | undefined;

  const repository = createFirestoreRepository({
    db,
    uid: user.uid,
    access,
    onDenied: () => watch.check(),
  });
  const watch = watchAccess(
    db,
    email,
    access,
    () => void leave().then(() => tellEnded(withdrawn())),
  );
  // Another account, or none: Google ended it, or another tab did and its message is still to come. Entries that were
  // not sent stay on the device for the same person's next sign-in.
  const stopAuth = onAuthStateChanged(auth, (now) => {
    if (now?.uid === user.uid) return;
    void release().then(() => tellEnded(now ? undefined : endedByGoogle()));
  });
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
  if (channel) channel.onmessage = () => void release().then(() => tellEnded());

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
      writeMarker({ config, stale: true });
      // The other tabs first: the copy can't be deleted while one has it open.
      channel?.postMessage('leave');
      await close();
      // Whatever was set up for this person since the sign-out began goes now too.
      const [cleared] = await Promise.all([clearStore(db), signOut(auth).then(tellNobodySignedIn)]);
      if (cleared) dropMarker();
    })()
      .catch((error: unknown) => {
        // The marker is still there.
        console.error('Signing out is not finished yet', error);
      })
      .then(() => disconnect(parts)));

  function tellEnded(notice?: SessionNotice) {
    if (ended) return;
    ended = { notice };
    for (const listener of [...endListeners]) listener(notice);
  }

  const allSent = async () => {
    const limit = navigator.onLine ? SENDING_MS.online : SENDING_MS.offline;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), limit);
    });
    const sent = repository.settled().then(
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
      if (!released && !(await allSent()) && !window.confirm(UNSENT)) throw stillHere();
      await leave();
    },
    onEnd(listener) {
      endListeners.add(listener);
      // It may have ended while the app was still loading.
      if (ended) {
        const { notice } = ended;
        queueMicrotask(() => endListeners.has(listener) && listener(notice));
      }
      return () => endListeners.delete(listener);
    },
  };
}
