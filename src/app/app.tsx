import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resumeSession, signInMethods } from '../auth/registry.ts';
import type { Session, SignInMethod } from '../auth/types.ts';
import { SessionProvider, type SessionValue } from '../data/session-context.tsx';
import type { Catalog } from '../shared/domain/index.ts';
import { ToastProvider, useToast } from '../ui/index.ts';
import { MountSlot } from './mount-slot.tsx';
import { navigate } from './router.ts';
import { Shell } from './shell.tsx';
import { SignIn } from './sign-in.tsx';

type Opened = { session: Session; catalog: Catalog };
type State = 'starting' | 'signed-out' | Opened;

async function withCatalog(session: Session): Promise<Opened> {
  try {
    const { loadCatalog } = await import('../catalog/index.ts');
    return { session, catalog: await loadCatalog() };
  } catch (error) {
    // Nothing will use this session. Not a sign-out: the next start can go on with it.
    void session.repository.close().catch(() => undefined);
    throw error;
  }
}

async function start(methods: readonly SignInMethod[]): Promise<State> {
  try {
    const session = await resumeSession(new URL(location.href), methods);
    return session ? await withCatalog(session) : 'signed-out';
  } catch (error) {
    console.error('The app could not start', error);
    return 'signed-out';
  }
}

/** The whole app: it starts or resumes a session, and shows the sign-in screen without one. */
export function App({ methods = signInMethods }: { methods?: readonly SignInMethod[] }) {
  return (
    <ToastProvider>
      <Sessions methods={methods} />
    </ToastProvider>
  );
}

function Sessions({ methods }: { methods: readonly SignInMethod[] }) {
  const toast = useToast();
  const [tabId, setTabId] = useState<string | null>(null);
  const [state, setState] = useState<State>('starting');
  const started = useRef(false);
  const open = typeof state === 'object' ? state : null;

  useEffect(() => {
    // Once, also when React mounts twice in development: a session is not something to open twice.
    if (started.current) return;
    started.current = true;
    void start(methods).then(setState);
  }, [methods]);

  const leave = useCallback(() => {
    setState('signed-out');
    toast.clear();
    // Also drops `?demo=1`, which would open the demo again on a reload.
    navigate('/', { replace: true });
  }, [toast]);

  useEffect(() => open?.session.onEnd?.(leave), [open, leave]);

  const value = useMemo<SessionValue | null>(
    () =>
      open && {
        ...open,
        signOut: async () => {
          try {
            await open.session.signOut();
          } catch (error) {
            console.error('Signing out failed', error);
            toast.show({ message: 'That didn’t work. You are still signed in.' });
            return;
          }
          leave();
        },
      },
    [open, leave, toast],
  );

  const signIn = async (method: SignInMethod) => {
    const session = await method.signIn();
    if (session) setState(await withCatalog(session));
  };

  return (
    <SessionProvider value={value}>
      <MountSlot slot="banner" tabId={tabId} />
      {state === 'starting' ? <p className="sr-only">Loading</p> : null}
      {state === 'signed-out' ? <SignIn methods={methods} onChoose={signIn} /> : null}
      {value ? <Shell onTab={setTabId} /> : null}
      <MountSlot slot="overlay" tabId={tabId} />
    </SessionProvider>
  );
}
