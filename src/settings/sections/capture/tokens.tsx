// The tokens that let a phone add to this member's inbox, and do nothing else.
import { useCallback, useEffect, useRef, useState, type RefObject, type SubmitEvent } from 'react';
import { useService } from '../../../data/hooks.ts';
import { formatDay } from '../../../ledger-ui/index.ts';
import { errorText } from '../../../mounts/capture_inbox/error-text.ts';
import {
  MAX_CAPTURE_TOKENS,
  MAX_TOKEN_LABEL,
  ServiceError,
  type CaptureToken,
  type NewCaptureToken,
} from '../../../shared/api/index.ts';
import { Button, Field, Sheet, Skeleton, TextInput, useToast } from '../../../ui/index.ts';
import { CopyField } from '../../copy-field.tsx';

const LIMITS = `A name has up to ${MAX_TOKEN_LABEL} characters, and you can have ${MAX_CAPTURE_TOKENS} tokens.`;

const serviceError = (error: unknown): ServiceError =>
  error instanceof ServiceError ? error : new ServiceError('unavailable', 'The tokens failed.');

export function useTokens() {
  const { captureTokens } = useService();
  const [tokens, setTokens] = useState<CaptureToken[] | null>(null);
  const [error, setError] = useState<ServiceError | null>(null);

  const load = useCallback(() => {
    captureTokens.list().then(
      (list) => {
        setTokens(list);
        setError(null);
      },
      (failure: unknown) => setError(serviceError(failure)),
    );
  }, [captureTokens]);
  useEffect(() => load(), [load]);

  return { service: captureTokens, tokens, setTokens, error, load };
}

export function Tokens({ tokens: state }: { tokens: ReturnType<typeof useTokens> }) {
  const { service, tokens, setTokens, error, load } = state;
  const toast = useToast();
  const [made, setMade] = useState<NewCaptureToken | null>(null);
  const [revoking, setRevoking] = useState<CaptureToken | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const secret = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (made) secret.current?.focus();
  }, [made]);

  if (error) {
    return (
      <div className="grid justify-items-start gap-2">
        <p>{errorText(error, 'The list of tokens')}</p>
        <Button size="sm" onClick={load}>
          Try again
        </Button>
      </div>
    );
  }
  if (!tokens) return <Skeleton />;

  const revoke = async (token: CaptureToken) => {
    setBusy(true);
    try {
      await service.revoke(token.id);
    } catch (failure) {
      toast.show({ message: errorText(serviceError(failure), 'Revoking a token') });
      setBusy(false);
      return;
    }
    setBusy(false);
    setTokens(tokens.filter((other) => other.id !== token.id));
    if (made?.info.id === token.id) setMade(null);
    setRevoking(null);
    toast.show({ message: `Revoked ${token.label}.` });
    // The button that opened the sheet is gone with its row.
    setTimeout(() => heading.current?.focus());
  };

  return (
    <div className="grid gap-4">
      {made ? (
        <div className="grid gap-2 rounded-xl border border-accent p-3">
          <CopyField
            inputRef={secret}
            label="New token"
            hint="Copy it into your phone now. It is shown this once only."
            value={made.token}
          />
          <Button
            variant="quiet"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              setMade(null);
              heading.current?.focus();
            }}
          >
            Done, I have copied it
          </Button>
        </div>
      ) : null}
      <section className="grid gap-2">
        <h3 ref={heading} tabIndex={-1} className="font-semibold outline-none">
          Your tokens
        </h3>
        {tokens.length === 0 ? (
          <p className="text-ink-muted">You have no token yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium wrap-break-word">{token.label}</p>
                  <p className="text-sm text-ink-muted">
                    Made {formatDay(token.createdOn)} ·{' '}
                    {token.lastUsedOn ? `last used ${formatDay(token.lastUsedOn)}` : 'not used yet'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="quiet"
                  aria-label={`Revoke ${token.label}`}
                  onClick={() => setRevoking(token)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {tokens.length >= MAX_CAPTURE_TOKENS ? (
        <p>
          You have {MAX_CAPTURE_TOKENS} tokens, the most there can be. Revoke one to make another.{' '}
          {LIMITS}
        </p>
      ) : (
        <CreateToken
          inputRef={name}
          create={async (label) => {
            const created = await service.create(label);
            setTokens((now) => [created.info, ...(now ?? [])]);
            setMade(created);
          }}
        />
      )}
      {revoking ? (
        <Sheet
          open
          onClose={() => setRevoking(null)}
          title={`Revoke ${revoking.label}?`}
          footer={
            <div className="flex gap-2">
              <Button onClick={() => setRevoking(null)} data-autofocus="">
                Keep it
              </Button>
              <Button
                variant="danger"
                className="ml-auto"
                disabled={busy}
                onClick={() => void revoke(revoking)}
              >
                Revoke
              </Button>
            </div>
          }
        >
          <p>
            The phone that uses it can’t send purchases any more. What it sent already stays in your
            inbox.
          </p>
        </Sheet>
      ) : null}
    </div>
  );
}

function CreateToken({
  inputRef,
  create,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  create: (label: string) => Promise<void>;
}) {
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const fail = (message: string) => {
    setError(message);
    inputRef.current?.focus();
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy) return;
    // As the server counts it.
    const name = label.replace(/\s+/g, ' ').trim();
    if (name === '') return fail('Enter a name, such as the phone’s.');
    if (name.length > MAX_TOKEN_LABEL) {
      return fail(`Use ${MAX_TOKEN_LABEL} characters or fewer.`);
    }
    setBusy(true);
    try {
      await create(name);
      setLabel('');
    } catch (failure) {
      const known = serviceError(failure);
      fail(
        known.code === 'limit_reached'
          ? `You have ${MAX_CAPTURE_TOKENS} tokens already. Revoke one first.`
          : errorText(known, 'Making a token'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      aria-label="Make a token"
      className="grid gap-2"
      onSubmit={(event) => void submit(event)}
    >
      <Field label="Name for a new token" hint={LIMITS} error={error}>
        <TextInput
          ref={inputRef}
          value={label}
          autoComplete="off"
          placeholder="My phone"
          onChange={(event) => {
            setError(undefined);
            setLabel(event.target.value);
          }}
        />
      </Field>
      <Button type="submit" variant="primary" className="justify-self-start" disabled={busy}>
        Make token
      </Button>
    </form>
  );
}
