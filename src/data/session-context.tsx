import { createContext, use, type ReactNode } from 'react';
import type { Session } from '../auth/types.ts';
import type { Catalog } from '../shared/domain/index.ts';

export interface SessionValue {
  session: Session;
  catalog: Catalog;
  /** Ends the session and shows the sign-in screen; never rejects, as a failure says so itself. Use this one. */
  signOut(): Promise<void>;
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
