// How a session starts. A session is everything the app needs: who is signed in, and where their household is kept.
import type { HouseholdRepository } from '../data/repository.ts';
import type { HouseholdService } from '../data/service.ts';
import type { RegistryItem } from '../registry/collect.ts';

/**
 * Why there is no session, or why it goes on, in words that the person is shown as they are. Only for what they should
 * know: anything else that fails is an ordinary error. It may end up in a log, so no names or addresses.
 */
export class SessionNotice extends Error {
  override name = 'SessionNotice';
}

const nobodyListeners = new Set<() => void>();

/**
 * Hears when a way to sign in finds that nobody is signed in on this device. Having no session doesn't say that: the
 * demo was left, or a start failed, while someone stays signed in. Returns how to stop listening.
 */
export function onNobodySignedIn(listener: () => void) {
  nobodyListeners.add(listener);
  return () => void nobodyListeners.delete(listener);
}

/** For a sign-in method, and only when it knows. */
export function tellNobodySignedIn() {
  for (const listener of [...nobodyListeners]) listener();
}

export interface Session {
  kind: 'demo' | 'household';
  repository: HouseholdRepository;
  service: HouseholdService;
  /**
   * Ends the session and releases what it holds. Components call `useSessionValue().signOut`, which also leaves. Rejects
   * when the person stays signed in, with a `SessionNotice` when there is a reason to tell.
   */
  signOut(): Promise<void>;
  /** Tells when the session ends by itself, as when access is withdrawn, and why. Returns how to stop listening. */
  onEnd?(listener: (notice?: SessionNotice) => void): () => void;
  /** Only in the demo: back to the sample data. */
  reset?(): Promise<void>;
}

/**
 * One way in, in `src/auth/methods/<id>/index.ts` as the default export, and one button on the sign-in screen.
 * Keep the module small, and import what it needs when it is used: it loads before anyone is signed in.
 */
export interface SignInMethod extends RegistryItem {
  label: string;
  emphasis: 'primary' | 'secondary';
  /** The methods are asked in this order at start, lowest first, whatever `order` says about the buttons. */
  resumeOrder: number;
  /**
   * At start: the session to go on with, or `null`. It may not show anything itself. What the person should know, as
   * after coming back from another page, it throws as a `SessionNotice`.
   */
  resume(url: URL): Promise<Session | null>;
  /** After a tap on the button. `null`: the person changed their mind. A `SessionNotice` is shown as it is. */
  signIn(): Promise<Session | null>;
}

export const defineSignInMethod = (method: SignInMethod): SignInMethod => method;
