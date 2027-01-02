import { useSessionValue } from '../../data/session-context.tsx';
import { Button, useToast } from '../../ui/index.ts';
import { defineMount } from '../types.ts';

function DemoBanner() {
  const { session, signOut } = useSessionValue();
  const toast = useToast();
  const { kind, reset } = session;
  if (kind !== 'demo') return null;
  return (
    <aside
      aria-label="Demo"
      className="bg-accent-soft pt-[env(safe-area-inset-top)] text-sm text-accent-text"
    >
      <div className="mx-auto flex w-full max-w-5xl items-center gap-1 py-0.5 pr-1 pl-4">
        <p className="min-w-0 flex-1">You are in the demo. All of it is made up.</p>
        {reset ? (
          <Button
            variant="quiet"
            size="sm"
            onClick={() =>
              void reset().then(
                () => toast.show({ message: 'The demo starts over' }),
                () => toast.show({ message: 'The demo could not be reset' }),
              )
            }
          >
            Reset
          </Button>
        ) : null}
        <Button variant="quiet" size="sm" onClick={() => void signOut()}>
          Sign in
        </Button>
      </div>
    </aside>
  );
}

export default defineMount({
  id: 'demo_banner',
  order: 10,
  slot: 'banner',
  scope: 'session',
  Component: DemoBanner,
});
