// How a session starts. A session is everything the app needs: who is signed in, and where their household is kept.
import type { HouseholdRepository } from '../data/repository.ts';
import type { HouseholdService } from '../data/service.ts';
import type { RegistryItem } from '../registry/collect.ts';

export interface Session {
  kind: 'demo' | 'household';
  repository: HouseholdRepository;
  service: HouseholdService;
  /** Ends the session and releases what it holds. Components call `useSessionValue().signOut`, which also leaves. */
  signOut(): Promise<void>;
  /** Tells when the session ends by itself, as when access is withdrawn. Returns how to stop listening. */
  onEnd?(listener: () => void): () => void;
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
  /** At start: the session to go on with, or `null`. It may not show anything. */
  resume(url: URL): Promise<Session | null>;
  /** After a tap on the button. `null`: the person changed their mind. */
  signIn(): Promise<Session | null>;
}

export const defineSignInMethod = (method: SignInMethod): SignInMethod => method;
