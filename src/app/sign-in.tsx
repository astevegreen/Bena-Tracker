import { useState } from 'react';
import type { SignInMethod } from '../auth/types.ts';
import { Button } from '../ui/index.ts';

export function SignIn({
  methods,
  onChoose,
}: {
  methods: readonly SignInMethod[];
  onChoose: (method: SignInMethod) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const choose = async (method: SignInMethod) => {
    setBusy(true);
    setFailed(false);
    try {
      await onChoose(method);
    } catch (error) {
      console.error(`Sign-in method ${method.id} failed`, error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-8">
      <title>Bena-Tracker</title>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">Bena-Tracker</h1>
        <p className="text-ink-muted">
          Your credit card perks and credits, in one place, before they expire.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        {methods.map((method) => (
          <Button
            key={method.id}
            variant={method.emphasis}
            full
            disabled={busy}
            onClick={() => void choose(method)}
          >
            {method.label}
          </Button>
        ))}
      </div>
      <p role="alert" className="min-h-6 text-danger">
        {failed ? 'That didn’t work. Check your connection and try again.' : null}
      </p>
    </main>
  );
}
