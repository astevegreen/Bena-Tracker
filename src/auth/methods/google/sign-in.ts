// From a tap, or from an earlier visit, to an open household.
import { signOut, type User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { readAccess, type Access } from '../../../data/firestore/access.ts';
import { prepareHousehold } from '../../../data/firestore/first-use.ts';
import { clearStore, openStore } from '../../../data/firestore/store.ts';
import { SessionNotice, type Session } from '../../types.ts';
import { loadConfig, type ProjectConfig } from './config.ts';
import { answerOfGoogle, askGoogle, connect, disconnect, type Connection } from './firebase.ts';
import { dropMarker, readMarker, readRedirect, writeMarker, writeRedirect } from './marker.ts';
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
  const connection = await connect(config);
  return orDisconnect(connection, async () => {
    const { auth } = connection;
    await auth.authStateReady();
    // Someone is still there when the connection broke before the household opened: go on with them.
    if (!auth.currentUser) {
      const answered = await askGoogle(auth, () => writeRedirect(config));
      writeRedirect(null);
      if (!answered) return null;
    }
    return auth.currentUser && enter(connection, auth.currentUser, config);
  });
}

/** Does nothing when this device remembers nobody. */
export async function resumeGoogle(): Promise<Session | null> {
  const asked = readRedirect();
  const marker = readMarker();
  const config = asked ?? marker?.config;
  if (!config) return null;
  // Once only, whatever comes of it: the button is there for another try.
  writeRedirect(null);
  const connection = await connect(config);
  return orDisconnect(connection, async () => {
    const { app, auth } = connection;
    if (asked) {
      try {
        const answered = await answerOfGoogle(auth);
        if (answered && auth.currentUser) return await enter(connection, auth.currentUser, config);
      } catch (error) {
        if (error instanceof SessionNotice) throw error;
        // They tapped the button on this very page a moment ago, so they wait for an answer.
        console.error('Signing in with Google failed', error);
        throw didNotWork();
      }
    }
    if (!marker) return null;
    if (!marker.uid) {
      await forget(connection);
      return null;
    }
    await auth.authStateReady();
    const user = auth.currentUser;
    // Google ended it, as after a change of password. Their copy stays for when they sign in again, since it can have
    // entries that were never sent; anybody else's sign-in deletes it.
    if (!user?.email || user.uid !== marker.uid) return null;
    const { email } = user;
    const { db, stale } = await openStore(app, { empty: marker.stale });
    if (marker.stale && !stale) writeMarker({ config, uid: user.uid });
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
  });
}

/** A fresh sign-in: the server has to say that this person is invited. */
async function enter(connection: Connection, user: User, config: ProjectConfig): Promise<Session> {
  const { app, auth } = connection;
  const { email, emailVerified } = user;
  if (!email || !emailVerified) {
    await signOut(auth);
    throw notConfirmed();
  }

  const before = readMarker();
  const own = before?.uid === user.uid && !before.stale;
  // What someone else left on this device goes first. If this stops halfway, the next start finishes it.
  if (!own) writeMarker({ config, stale: true });
  const { db, stale } = await openStore(app, { empty: !own });
  const access: Access | null = await readAccess(db, email, 'server');
  if (!access) {
    writeMarker({ config, stale: true });
    await forget(connection, db);
    throw notInvited();
  }
  await prepareHousehold(db, access, { displayName: user.displayName });
  writeMarker({ config, uid: user.uid, ...(stale && { stale }) });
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
