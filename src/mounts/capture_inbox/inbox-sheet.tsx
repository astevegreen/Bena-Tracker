// The purchases that phones sent: each is confirmed and logged, or dismissed. Nothing is logged by itself.
import { useLayoutEffect, useRef, useState } from 'react';
import { useSettings, useToday } from '../../data/hooks.ts';
import { formatDay } from '../../ledger-ui/index.ts';
import { MAX_PENDING_CAPTURES, type Capture } from '../../shared/api/index.ts';
import { Button, EmptyState, formatMoney, Sheet, Skeleton, useToast } from '../../ui/index.ts';
import { CaptureReview } from './capture-review.tsx';
import { errorText } from './error-text.ts';
import { isOpen, purchaseDay, type Logged, type LoggedState } from './logged.ts';
import { useInbox } from './store.ts';

/** A full inbox can hold thousands: the rest comes on request. */
const PAGE = 30;

export function InboxSheet({
  logged,
  onClose,
}: {
  /** `null` while that isn't known. */
  logged: Logged | null;
  onClose: () => void;
}) {
  const { inbox, captures, error, loading } = useInbox();
  const timezone = useSettings().value?.timezone;
  const today = useToday().value;
  const toast = useToast();
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const body = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  // A button that was tapped is often gone with the tap: focus moves on to what comes next.
  useLayoutEffect(() => {
    const key = focusNext.current;
    if (key === null) return;
    focusNext.current = null;
    const found = [...(body.current?.querySelectorAll<HTMLElement>('[data-focus]') ?? [])].find(
      (element) => element.dataset.focus === key,
    );
    (found ?? body.current)?.focus();
  });

  const ready =
    captures !== null && logged !== null && today !== undefined && timezone !== undefined;
  const review = ready
    ? captures.find((capture) => capture.id === reviewing && isOpen(logged, capture.id))
    : undefined;

  /** The row that takes this one's place. */
  const after = (id: string): string => {
    const waiting = (captures ?? []).filter((c) => logged === null || isOpen(logged, c.id));
    const at = waiting.findIndex((c) => c.id === id);
    const next = waiting[at + 1] ?? waiting[at - 1];
    return next ? `review:${next.id}` : 'list';
  };

  const back = (focus: string) => {
    focusNext.current = focus;
    setReviewing(null);
  };

  const dismiss = async ({ id, merchant }: Capture) => {
    const then = after(id);
    setDismissing(id);
    const left = await inbox.resolve(id, 'dismissed');
    setDismissing(null);
    if (!left) {
      toast.show({ message: 'That didn’t work. Check your connection and try again.' });
      return;
    }
    focusNext.current = then;
    setAsking(null);
    toast.show({ message: `Dismissed · ${merchant}` });
  };

  const row = (capture: Capture, day: string, state: LoggedState | undefined) => {
    const name = `${capture.merchant}, ${formatMoney(capture.amountCents)}`;
    return (
      <li key={capture.id} className="grid gap-2 py-3">
        <div>
          <p className="flex items-baseline gap-3">
            <span className="min-w-0 flex-1 font-semibold wrap-break-word">{capture.merchant}</span>
            <span className="shrink-0 tabular-nums">{formatMoney(capture.amountCents)}</span>
          </p>
          <p className="text-sm wrap-break-word text-ink-muted">
            {[formatDay(day), capture.card].filter(Boolean).join(' · ')}
          </p>
        </div>
        {state === 'unknown' && asking !== capture.id ? (
          <p className="text-sm">
            The app closed before this was saved as spend. Look at the card’s spend first: confirm
            again only if this purchase is missing there, or else dismiss it. If it was for an
            offer, check that the offer’s state is right too.
          </p>
        ) : null}
        {state === 'saving' ? (
          <p className="text-sm">Logged. It leaves the inbox once it is saved.</p>
        ) : state === 'saved' ? (
          <p className="text-sm">Logged. It leaves the inbox once the server can be reached.</p>
        ) : asking === capture.id ? (
          <div role="group" aria-label={`Dismiss ${name}?`} className="grid gap-2">
            <p className="text-sm">Dismiss it? It can’t be brought back.</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="danger"
                disabled={dismissing === capture.id}
                onClick={() => void dismiss(capture)}
              >
                Dismiss it
              </Button>
              <Button
                size="sm"
                data-focus={`keep:${capture.id}`}
                onClick={() => {
                  focusNext.current = `dismiss:${capture.id}`;
                  setAsking(null);
                }}
              >
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              data-focus={`review:${capture.id}`}
              aria-label={`Confirm and log: ${name}`}
              onClick={() => {
                focusNext.current = 'back';
                setAsking(null);
                setReviewing(capture.id);
              }}
            >
              Confirm and log
            </Button>
            <Button
              size="sm"
              variant="quiet"
              data-focus={`dismiss:${capture.id}`}
              aria-label={`Dismiss: ${name}`}
              onClick={() => {
                focusNext.current = `keep:${capture.id}`;
                setAsking(capture.id);
              }}
            >
              Dismiss
            </Button>
          </div>
        )}
      </li>
    );
  };

  const content = () => {
    if (!ready) {
      return captures === null && error && !loading ? (
        <EmptyState
          title={errorText(error, 'The inbox')}
          action={<Button onClick={() => void inbox.refresh()}>Try again</Button>}
        />
      ) : (
        <Skeleton />
      );
    }
    if (review) {
      return (
        <div className="grid gap-3">
          <Button
            variant="quiet"
            size="sm"
            className="justify-self-start"
            data-focus="back"
            onClick={() => back(`review:${review.id}`)}
          >
            Back to the list
          </Button>
          <CaptureReview
            key={review.id}
            capture={review}
            day={purchaseDay(review, timezone, today)}
            onWritten={inbox.wrote}
            onLogged={() => back(after(review.id))}
          />
        </div>
      );
    }
    return (
      <div className="grid gap-2">
        {error ? (
          <div className="grid justify-items-start gap-1">
            <p className="text-sm">{errorText(error, 'The inbox')}</p>
            <Button size="sm" onClick={() => void inbox.refresh()}>
              Try again
            </Button>
          </div>
        ) : null}
        {captures.length >= MAX_PENDING_CAPTURES ? (
          <p className="rounded-xl bg-notice-soft p-3 text-sm text-notice">
            {captures.length} purchases are waiting. A phone with {MAX_PENDING_CAPTURES} waiting
            can’t send more until some are confirmed or dismissed.
          </p>
        ) : null}
        {captures.length === 0 ? (
          <EmptyState title="Nothing to confirm" />
        ) : (
          <ul className="divide-y divide-line">
            {captures
              .slice(0, shown)
              .map((c) => row(c, purchaseDay(c, timezone, today), logged.get(c.id)))}
          </ul>
        )}
        {captures.length > shown ? (
          <Button variant="quiet" onClick={() => setShown(shown + PAGE)}>
            Show more ({captures.length - shown} left)
          </Button>
        ) : null}
      </div>
    );
  };

  return (
    <Sheet open onClose={onClose} title={review ? 'Log this purchase' : 'Purchases to confirm'}>
      <div ref={body} tabIndex={-1} className="outline-none">
        {content()}
      </div>
    </Sheet>
  );
}
