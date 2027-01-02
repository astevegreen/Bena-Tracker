// Firebase's side of signing in.
import { FirebaseError, deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getRedirectResult,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithPopup,
  signInWithRedirect,
  type Auth,
} from 'firebase/auth';
import { storageWorks } from '../../../data/firestore/store.ts';
import type { ProjectConfig } from './config.ts';

export interface Connection {
  app: FirebaseApp;
  auth: Auth;
}

const NAME = 'household';

/** A new one each time: what is left of an earlier attempt goes first. */
export async function connect(config: ProjectConfig): Promise<Connection> {
  await Promise.all(getApps().flatMap((app) => (app.name === NAME ? [disconnect({ app })] : [])));
  // The app's own address and not the project's: browsers keep the storage of two addresses apart, and a redirect
  // would come back without its answer. The Worker serves Google's pages here (worker/routes/auth-proxy.ts).
  const app = initializeApp({ ...config, authDomain: location.host }, NAME);
  // No resolver here but with each call: with one, the SDK loads Google's pages at every start.
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });
  return { app, auth };
}

/** Whoever is signed in stays so, for the next start. */
export const disconnect = ({ app }: Pick<Connection, 'app'>): Promise<void> =>
  deleteApp(app).catch(() => undefined);

const codeOf = (error: unknown) => (error instanceof FirebaseError ? error.code : undefined);

const CHANGED_THEIR_MIND = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
]);
const NO_POPUP = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

/**
 * Whether to leave the page for Google's instead of opening a window over it. Firebase prefers that on phones, where
 * windows are blocked or get lost, and an app on an iPhone's Home Screen is known to fail with a window: Safari opens
 * it, and it can't answer. On a computer a window is quicker, and the page stays as it is.
 */
const prefersRedirect = () =>
  matchMedia('(pointer: coarse)').matches ||
  matchMedia('(display-mode: standalone)').matches ||
  // What iPhones said before they knew `display-mode`.
  (navigator as { standalone?: boolean }).standalone === true;

const google = () => new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' });

/** `leaving` runs right before the page goes to Google. `false`: the person changed their mind. */
export async function askGoogle(auth: Auth, leaving: () => void): Promise<boolean> {
  // The answer to a redirect is kept in the browser's storage, so without any only a window works.
  const canRedirect = await storageWorks();
  if (!(canRedirect && prefersRedirect())) {
    try {
      await signInWithPopup(auth, google(), browserPopupRedirectResolver);
      return true;
    } catch (error) {
      const code = codeOf(error) ?? '';
      if (CHANGED_THEIR_MIND.has(code)) return false;
      if (!canRedirect || !NO_POPUP.has(code)) throw error;
    }
  }
  leaving();
  // The page is gone before this ends, unless the browser kept it and the person came back to it.
  const back = new Promise<void>((resolve) => {
    addEventListener('pageshow', ({ persisted }) => persisted && resolve());
  });
  await Promise.race([signInWithRedirect(auth, google(), browserPopupRedirectResolver), back]);
  return false;
}

/** After a redirect. `false`: the person came back without signing in. */
export async function answerOfGoogle(auth: Auth): Promise<boolean> {
  try {
    return (await getRedirectResult(auth, browserPopupRedirectResolver)) !== null;
  } catch (error) {
    if (CHANGED_THEIR_MIND.has(codeOf(error) ?? '')) return false;
    throw error;
  }
}
