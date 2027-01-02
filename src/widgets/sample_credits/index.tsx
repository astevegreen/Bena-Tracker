// A sample that proves the seams: it joins Today by itself, reads the household and logs with an undo. The real
// credit widgets replace it: delete this folder and tests/widgets/sample_credits/, and nothing else changes.
import { useClaims } from '../../data/claims.ts';
import { useBenefitStates } from '../../data/hooks.ts';
import { Button, Card, EmptyState, Money, Skeleton } from '../../ui/index.ts';
import { defineWidget } from '../types.ts';

const SHOWN = 3;

function SampleCredits() {
  const states = useBenefitStates();
  const claims = useClaims();
  const left = (states.value ?? []).filter(
    (state) => state.status !== 'locked' && (state.remainingCents ?? 0) > 0,
  );
  return (
    <Card title="Some credits left">
      {states.status === 'loading' ? <Skeleton /> : null}
      {states.status === 'error' ? <EmptyState title="The credits can’t be read" /> : null}
      {states.status === 'ready' && left.length === 0 ? (
        <EmptyState title="Every credit is used" />
      ) : null}
      <ul className="divide-y divide-line">
        {left.slice(0, SHOWN).map((state) => (
          <li key={state.key} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p>{state.benefit.name}</p>
              <p className="text-sm text-ink-muted">{state.card.label}</p>
            </div>
            <Money cents={state.remainingCents ?? 0} />
            <Button
              size="sm"
              disabled={!claims}
              aria-label={`Log ${state.benefit.name}, ${state.card.label}`}
              onClick={() => claims?.log(state)}
            >
              Log
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default defineWidget({
  id: 'sample_credits',
  order: 900,
  title: 'Sample',
  defaultTab: 'today',
  Component: SampleCredits,
});
