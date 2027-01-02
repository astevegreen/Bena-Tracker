// The calendar address. It is shown once, when it is made: the server keeps only a hash of it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useService } from '../../../data/hooks.ts';
import { useSessionValue } from '../../../data/session-context.tsx';
import { formatDay } from '../../../ledger-ui/text.ts';
import { ServiceError, type CalendarSubscription } from '../../../shared/api/index.ts';
import { Button, Field, Sheet, Skeleton, TextInput, useToast } from '../../../ui/index.ts';
import { Subscribe } from './subscribe.tsx';

type State =
  | { status: 'loading' }
  | { status: 'failed'; offline: boolean }
  | { status: 'ready'; subscription: CalendarSubscription };

const isOffline = (error: unknown) => error instanceof ServiceError && error.code === 'offline';

const CONFIRM = {
  replace: {
    title: 'Replace the calendar address?',
    body: 'The old address stops working at once. Every calendar that uses it needs the new one.',
    action: 'Replace address',
  },
  revoke: {
    title: 'Revoke the calendar address?',
    body:
      'The address stops working at once, and the server deletes the calendar it held. A calendar subscribed to it ' +
      'stops updating.',
    action: 'Revoke address',
  },
};

export function Address() {
  const { calendar } = useService();
  const demo = useSessionValue().session.kind === 'demo';
  const toast = useToast();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string>();
  const [asking, setAsking] = useState<keyof typeof CONFIRM | null>(null);
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const revoked = useRef(false);

  useEffect(() => {
    let gone = false;
    calendar.status().then(
      (subscription) => {
        if (!gone) setState({ status: 'ready', subscription });
      },
      (error: unknown) => {
        if (!gone) setState({ status: 'failed', offline: isOffline(error) });
      },
    );
    return () => {
      gone = true;
    };
  }, [calendar, attempt]);

  // The button that was tapped is gone by now, so the focus goes on to what took its place.
  useEffect(() => {
    if (url !== undefined) field.current?.focus();
  }, [url]);
  const active = state.status === 'ready' && state.subscription.active;
  useEffect(() => {
    if (active || !revoked.current) return;
    revoked.current = false;
    create.current?.focus();
  }, [active]);

  const run = useCallback(
    async (work: () => Promise<void>) => {
      if (busy.current) return;
      busy.current = true;
      setWorking(true);
      try {
        await work();
      } catch (error) {
        toast.show({
          message: isOffline(error)
            ? 'There’s no connection. Try again when you’re back online.'
            : 'That didn’t work. Try again in a moment.',
        });
      } finally {
        busy.current = false;
        setWorking(false);
      }
    },
    [toast],
  );

  const make = () =>
    run(async () => {
      const made = await calendar.create();
      setUrl(made.url);
      // The day it was made is nice to have, and not worth losing the address over.
      const subscription = await calendar.status().catch(() => ({ active: true }));
      setState({ status: 'ready', subscription });
    });

  const revoke = () =>
    run(async () => {
      await calendar.revoke();
      revoked.current = true;
      setUrl(undefined);
      setState({ status: 'ready', subscription: { active: false } });
      toast.show({ message: 'The calendar address is revoked.' });
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url ?? '');
      toast.show({ message: 'Address copied.' });
    } catch {
      field.current?.focus();
      field.current?.select();
      toast.show({ message: 'Copying didn’t work. The address is selected: copy it yourself.' });
    }
  };

  const confirm = () => {
    const what = asking;
    setAsking(null);
    if (what === 'replace') void make();
    else if (what === 'revoke') void revoke();
  };

  if (state.status === 'loading') return <Skeleton />;
  if (state.status === 'failed') {
    return (
      <div className="grid justify-items-start gap-2">
        <p>
          {state.offline
            ? 'The calendar address can’t be checked without a connection.'
            : 'The calendar address can’t be checked right now.'}
        </p>
        <Button
          onClick={() => {
            setState({ status: 'loading' });
            setAttempt((times) => times + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const { subscription } = state;
  return (
    <div className="grid gap-3" aria-busy={working}>
      {url !== undefined ? (
        <>
          <Field
            label="Calendar address"
            hint="Add or copy it now: it is shown this one time and can’t be shown again. Whoever has the address can read the calendar."
          >
            <TextInput
              ref={field}
              value={url}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </Field>
          {demo ? (
            <p className="text-sm text-ink-muted">This address is made up.</p>
          ) : (
            <Subscribe url={url} />
          )}
          <Button className="justify-self-start" onClick={() => void copy()}>
            Copy address
          </Button>
        </>
      ) : subscription.active ? (
        <p>
          {subscription.createdOn
            ? `A calendar address was made on ${formatDay(subscription.createdOn)}.`
            : 'A calendar address is in use.'}{' '}
          It can’t be shown again. To add it to another calendar, or if you have lost it, replace
          it: the new address comes with buttons that add it. The old one stops working.
        </p>
      ) : (
        <p>Make an address that your calendar app can subscribe to, to see the dates there.</p>
      )}

      {subscription.active ? (
        <>
          <p className="text-sm text-ink-muted">
            Dates appear after the next daily run, within a day, and then whenever your calendar app
            refreshes.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAsking('replace')}>Replace address</Button>
            <Button variant="danger" onClick={() => setAsking('revoke')}>
              Revoke address
            </Button>
          </div>
        </>
      ) : (
        <Button
          ref={create}
          variant="primary"
          className="justify-self-start"
          onClick={() => void make()}
        >
          Create calendar address
        </Button>
      )}

      <p role="status" className="text-sm text-ink-muted empty:hidden">
        {working ? 'Working…' : ''}
      </p>

      {asking ? (
        <Sheet
          open
          title={CONFIRM[asking].title}
          onClose={() => setAsking(null)}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <Button data-autofocus="" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button variant={asking === 'revoke' ? 'danger' : 'primary'} onClick={confirm}>
                {CONFIRM[asking].action}
              </Button>
            </div>
          }
        >
          <p>{CONFIRM[asking].body}</p>
        </Sheet>
      ) : null}
    </div>
  );
}
