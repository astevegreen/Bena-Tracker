import { useState } from 'react';
import { useToday } from '../../data/hooks.ts';
import { CreditList, resetText, useCreditStates } from '../../ledger-ui/index.ts';
import { Button, Card, EmptyState, Skeleton } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';
import { DAYS_AHEAD, soonest } from './soonest.ts';

const TITLE = 'Resetting soon';
/** Rows before "Show more": few enough that the widget below is a short scroll away on a phone. */
export const ROWS_SHOWN = 5;

function ExpiringSoon() {
  // A new key subscribes again, which starts a source that failed anew.
  const [attempt, setAttempt] = useState(0);
  return (
    <Card title={TITLE}>
      <Body
        key={attempt}
        onRetry={() => {
          setAttempt(attempt + 1);
        }}
      />
    </Card>
  );
}

function Body({ onRetry }: { onRetry: () => void }) {
  const states = useCreditStates();
  const today = useToday().value;
  const [all, setAll] = useState(false);
  if (states.status === 'error') {
    return (
      <EmptyState
        title="The credits can’t be read"
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    );
  }
  if (states.status === 'loading' || !today) return <Skeleton />;

  const due = soonest(states.value, today);
  const shown = all ? due : due.slice(0, ROWS_SHOWN);
  const more = due.length - ROWS_SHOWN;
  // One day for every row is said once, above them.
  const first = shown[0] && resetText(shown[0]);
  const reset =
    shown.length > 1 && shown.every((state) => resetText(state) === first) ? first : undefined;

  return (
    <>
      {reset ? <p className="text-sm text-ink-muted">{reset}</p> : null}
      {/* It stays when empty: it holds the open sheet, and takes the focus of the last row to leave. */}
      <CreditList states={shown} label={TITLE} reset={reset} />
      {due.length === 0 ? (
        <EmptyState title={`No credit with something left resets in the next ${DAYS_AHEAD} days`} />
      ) : null}
      {more > 0 ? (
        <Button
          variant="quiet"
          full
          aria-expanded={all}
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? 'Show fewer' : `Show ${more} more`}
        </Button>
      ) : null}
    </>
  );
}

export default defineWidget({
  id: 'expiring_soon',
  order: 20,
  title: TITLE,
  Component: ExpiringSoon,
});
