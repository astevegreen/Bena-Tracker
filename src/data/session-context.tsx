import { createContext, use, type ReactNode } from 'react';
import type { Session } from '../auth/types.ts';
import type { Catalog } from '../shared/domain/index.ts';

export interface SessionValue {
  session: Session;
  catalog: Catalog;
  /** Ends the session and shows the sign-in screen; never rejects, as a failure says so itself. Use this one. */
  signOut(): Promise<void>;
}

/**
 * Work to do before a person signs out, while the session still answers. It keeps itself short and returns what to
 * run if they stay signed in after all.
 */
export type SignOutStep = () => Promise<() => void>;

const signOutSteps = new Set<SignOutStep>();

/** Returns how to take the step away again. */
export function addSignOutStep(step: SignOutStep): () => void {
  signOutSteps.add(step);
  return () => {
    signOutSteps.delete(step);
  };
}

/** Runs every step, and returns what undoes them. A step that fails holds nothing up. */
export async function prepareSignOut(): Promise<() => void> {
  const results = await Promise.allSettled([...signOutSteps].map((step) => step()));
  return () => {
    for (const result of results) if (result.status === 'fulfilled') result.value();
  };
}

const signedOutSteps = new Set<() => void>();

/** Something to do whenever the app finds that nobody is signed in, at a start too. */
export function addSignedOutStep(step: () => void): void {
  signedOutSteps.add(step);
}

export function runSignedOutSteps(): void {
  for (const step of signedOutSteps) step();
}

const SessionContext = createContext<SessionValue | null>(null);

/** `value` is `null` until someone is signed in. */
export function SessionProvider({
  value,
  children,
}: {
  value: SessionValue | null;
  children: ReactNode;
}) {
  return <SessionContext value={value}>{children}</SessionContext>;
}

/** For code that also runs on the sign-in screen: `null` there. */
export const useOptionalSession = (): SessionValue | null => use(SessionContext);

export function useSessionValue(): SessionValue {
  const value = use(SessionContext);
  if (!value) throw new Error('This component needs a signed-in session');
  return value;
}
