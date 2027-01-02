// Logging a purchase in a few taps: what a link from the phone brought, or the Which Card helper, ready to type.
// Nothing is logged until the person says so, and it all works offline.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useToday } from '../../data/hooks.ts';
import { usePurchaseLogging } from '../../mounts/capture_inbox/logging.ts';
import { PurchaseReview } from '../../mounts/capture_inbox/purchase-review.tsx';
import type { IsoDate } from '../../shared/domain/index.ts';
import { Button, Card, formatMoney, Skeleton } from '../../ui/index.ts';
import { WhichCard } from '../../which-card/view/which-card.tsx';
import { defineRoute } from '../types.ts';
import { handoff, PATH, takeFromAddress, watchAddress, type Handoff } from './handoff.ts';

watchAddress();

function QuickLog() {
  const brought = useSyncExternalStore(handoff.subscribe, handoff.get);
  const today = useToday().value;
  const top = useRef<HTMLDivElement>(null);
  // A link followed inside the app brings no event of its own.
  useEffect(takeFromAddress, []);

  const done = () => {
    handoff.clear();
    top.current?.focus();
  };

  return (
    <div ref={top} tabIndex={-1} className="outline-none">
      <Card>
        {!brought ? (
          <div className="grid gap-2">
            <p className="text-ink-muted">
              Type the shop and the amount, such as “$4 coffee”, then pick the card you used.
            </p>
            <WhichCard autoFocus headingLevel={2} />
          </div>
        ) : today === undefined ? (
          <Skeleton />
        ) : (
          <FromPhone brought={brought} today={today} onDone={done} />
        )}
      </Card>
    </div>
  );
}

function FromPhone({
  brought,
  today,
  onDone,
}: {
  brought: Handoff;
  today: IsoDate;
  onDone: () => void;
}) {
  const logging = usePurchaseLogging(today);
  const { merchant, amountCents, card } = brought;
  const words = [merchant, amountCents === undefined ? '' : formatMoney(amountCents)].filter(
    Boolean,
  );
  return (
    <div className="grid gap-3">
      <p className="wrap-break-word">
        <span className="font-semibold">From your phone</span>
        {words.length > 0 ? `: ${words.join(' · ')}` : ''}
      </p>
      <PurchaseReview
        // Another link is another purchase: nothing chosen for the last one stays.
        key={JSON.stringify(brought)}
        purchase={{ merchant, amountCents, cardHint: card, day: today }}
        logging={logging}
        onLogged={onDone}
      />
      <Button variant="quiet" className="justify-self-start" onClick={onDone}>
        Discard
      </Button>
    </div>
  );
}

export default defineRoute({
  id: 'quick-log',
  order: 30,
  path: PATH,
  title: 'Quick log',
  Component: QuickLog,
});
