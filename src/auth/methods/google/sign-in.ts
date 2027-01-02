// From a tap, or from an earlier visit, to an open household.
import type { FirebaseApp } from 'firebase/app';
import { signOut, type User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { readAccess, type Access } from '../../../data/firestore/access.ts';
import { prepareHousehold } from '../../../data/firestore/first-use.ts';
import { clearStore, openStore, withoutCopy, type Store } from '../../../data/firestore/store.ts';
import { SessionNotice, type Session } from '../../types.ts';
import { loadConfig, type ProjectConfig } from './config.ts';
import { answerOfGoogle, askGoogle, connect, disconnect, type Connection } from './firebase.ts';
import { unlessSigningIn, whileSigningIn } from './lock.ts';
import {
  dropMarker,
  isSignOut,
  readMarker,
  readRedirect,
  writeMarker,
  writeRedirect,
  type Marker,
} from './marker.ts';
import { openSession } from './session.ts';

const notSetUp = () =>
  new SessionNotice(
    'Signing in isn’t set up on this copy of the app yet. The demo works without it.',
  );
const notInvited = () =>
  new SessionNotice(
    'This Google account isn’t invited. Ask the person who runs this app to add its address, or sign in with another.',
  );
const notConfirmed = () =>
  new SessionNotice('Google hasn’t confirmed the address of this account, so it can’t be let in.');
const didNotWork = () =>
  new SessionNotice('Signing in didn’t work. Check your connection and try again.');

export async function signInWithGoogle(): Promise<Session | null> {
  const config = await loadConfig();
  if (!config) throw notSetUp();
  return whileSigningIn(async () => {
    const connection = await connect(config);
    return orDisconnect(connection, async () => {
      const { auth } = connection;
      await auth.authStateReady();
      // Someone who had signed out, but the page closed on the way.
      if (auth.currentUser && isSignOut(readMarker())) await signOut(auth);
      // Someone is still there when the connection broke before the household opened: go on with them.
      if (!auth.currentUser) {
        let answered: boolean;
        try {
          answered = await askGoogle(auth, () => writeRedirect(config));
        } finally {
          writeRedirect(null);
        }
        if (!answered) return null;
      }
      return auth.currentUser && enter(connection, auth.currentUser, config);
    });
  });
}

/** Does nothing when this device remembers nobody. */
export async function resumeGoogle(): Promise<Session | null> {
  const asked = readRedirect();
  const config = asked ?? readMarker()?.config;
  if (!config) return null;
  // Once only, whatever comes of it: the button is there for another try.
  writeRedirect(null);
  const start = async () => {
    const connection = await connect(config);
    return orDisconnect(
      connection,
      async () => (asked && (await comeBack(connection, config))) ?? goOn(connection, config),
    );
  };
  return asked ? whileSigningIn(start) : start();
}

/** From Google's page. `null`: without an answer. */
async function comeBack(connection: Connection, config: ProjectConfig): Promise<Session | null> {
  const { auth } = connection;
  try {
    const answered = await answerOfGoogle(auth);
    return answered && auth.currentUser ? await enter(connection, auth.currentUser, config) : null;
  } catch (error) {
    if (error instanceof SessionNotice) throw error;
    // They tapped the button on this very page a moment ago, so they wait for an answer.
    console.error('Signing in with Google failed', error);
    throw didNotWork();
  }
}

/** With whoever was signed in here before. */
async function goOn(connection: Connection, config: ProjectConfig): Promise<Session | null> {
  const { app, auth } = connection;
  await auth.authStateReady();
  const marker = readMarker();
  if (!marker) return null;
  if (isSignOut(marker)) {
    await unlessSigningIn(async () => {
      if (isSignOut(readMarker())) await forget(connection);
    });
    return null;
  }
  const user = auth.currentUser;
  // Google ended it, as after a change of password. Their copy stays for when they sign in again, since it can have
  // entries that were never sent; anybody else who gets in deletes it.
  if (!user?.email || user.uid !== marker.uid) {
    if (marker.stale) await openEmptied(app, marker);
    return null;
  }
  const { email } = user;
  const { db } = marker.stale
    ? ((await openEmptied(app, marker)) ?? (await openStore(app, 'ignore')))
    : await openStore(app);
  // The device's own answer comes first, so that the app opens without a connection. An old one is no risk: the
  // session asks the server as soon as there is a connection, and the rules let nobody in meanwhile.
  const access =
    (await readAccess(db, email, 'cache').catch(() => null)) ??
    (await readAccess(db, email, 'server'));
  if (!access) {
    writeMarker({ config, stale: true });
    await forget(connection, db);
    throw notInvited();
  }
  return openSession({ ...connection, db, user, email, access, config });
}

/** Another try at a copy that should be gone. `undefined`: not now, since another tab is signing in. */
const openEmptied = (app: FirebaseApp, { uid }: Marker): Promise<Store | undefined> =>
  unlessSigningIn(async () => {
    const now = readMarker();
    // Another tab was quicker, or someone else is there now.
    if (!now?.stale || now.uid !== uid) return undefined;
    const store = await openStore(app, 'empty');
    if (!store.stale) writeMarker({ config: now.config, ...(uid && { uid }) });
    return store;
  });

/** A fresh sign-in: the server has to say that this person is invited. */
async function enter(connection: Connection, user: User, config: ProjectConfig): Promise<Session> {
  const { app, auth } = connection;
  const { uid, email, emailVerified } = user;
  if (!email || !emailVerified) {
    await signOut(auth);
    throw notConfirmed();
  }

  // Before anything on the device changes: it may have someone else's entries, and this person may not get in.
  const access = await withoutCopy(app, async (db) => {
    const found: Access | null = await readAccess(db, email, 'server');
    if (found) await prepareHousehold(db, found, { displayName: user.displayName });
    return found;
  });
  const before = readMarker();
  if (!access) {
    if (before?.uid === uid) {
      writeMarker({ config, stale: true });
      await forget(connection);
    } else await signOut(auth);
    throw notInvited();
  }

  const own = before?.uid === uid && !before.stale;
  // What someone else left goes first. If this stops halfway, the next start finishes it.
  if (!own) writeMarker({ config, uid, stale: true });
  const { db, stale } = await openStore(app, own ? 'use' : 'empty');
  writeMarker({ config, uid, ...(stale && { stale }) });
  return openSession({ ...connection, db, user, email, access, config });
}

/** Signs out and deletes the device's copy. What doesn't work now is done at the next start. */
async function forget({ app, auth }: Connection, db?: Firestore) {
  await signOut(auth);
  if (await clearStore(db ?? (await openStore(app)).db)) dropMarker();
}

/** Nothing stays open behind the sign-in screen. */
async function orDisconnect(
  connection: Connection,
  work: () => Promise<Session | null>,
): Promise<Session | null> {
  let session: Session | null = null;
  try {
    session = await work();
    return session;
  } finally {
    if (!session) await disconnect(connection);
  }
}
