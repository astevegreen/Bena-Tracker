import { useState } from 'react';
import type { Frequency } from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { Button, Card, EmptyState, Skeleton } from '../ui/index.ts';
import { useUpcomingBenefits, type UpcomingBenefit } from './benefits.ts';
import { CreditList } from './credit-list.tsx';
import { formatDay, resetText } from './text.ts';
import { useCreditStates } from './use-credit-states.ts';

export interface CreditGroup {
  frequencies: readonly Frequency[];
  /** Absent: the widget's title says it. */
  title?: string;
}

export interface CreditWidgetProps {
  title: string;
  /** Each credit belongs to the group that names its frequency. An empty group isn't shown. */
  groups: readonly CreditGroup[];
  /** When no open card has a credit of these kinds. */
  empty: string;
  grid?: boolean;
}

/** A card with every credit of some frequencies, in any state: used and locked ones too. */
export function CreditWidget({ title, ...body }: CreditWidgetProps) {
  // A new key subscribes again, which starts a source that failed anew.
  const [attempt, setAttempt] = useState(0);
  return (
    <Card title={title}>
      <Body
        key={attempt}
        title={title}
        {...body}
        onRetry={() => {
          setAttempt(attempt + 1);
        }}
      />
    </Card>
  );
}

function Body({
  title,
  groups,
  empty,
  grid,
  onRetry,
}: CreditWidgetProps & { onRetry: () => void }) {
  const states = useCreditStates();
  const upcoming = useUpcomingBenefits();
  if (states.status === 'loading') return <Skeleton />;
  if (states.status === 'error') {
    return (
      <EmptyState
        title="The credits can’t be read"
        action={<Button onClick={onRetry}>Try again</Button>}
      />
    );
  }
  const filled = groups
    .map((group) => ({
      ...group,
      label: group.title ?? title,
      states: states.value.filter((s) => group.frequencies.includes(s.benefit.frequency)),
      upcoming: upcoming.filter((u) => group.frequencies.includes(u.benefit.frequency)),
    }))
    .filter((group) => group.states.length + group.upcoming.length > 0);
  if (filled.length === 0) return <EmptyState title={empty} />;

  return (
    <div className="grid gap-4">
      {filled.map((group) => {
        const reset = sharedReset(group.states);
        return (
          <div key={group.label}>
            {group.title || reset ? (
              <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                {group.title ? <h3 className="font-medium">{group.title}</h3> : null}
                {reset ? <p className="text-sm text-ink-muted">{reset}</p> : null}
              </div>
            ) : null}
            {group.states.length > 0 ? (
              <CreditList states={group.states} label={group.label} grid={grid} reset={reset} />
            ) : null}
            {group.upcoming.length > 0 ? (
              <UpcomingList label={`${group.label}, not started`} upcoming={group.upcoming} />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** What most of the credits say about their reset, so the heading can say it once. */
function sharedReset(states: readonly BenefitState[]): string | undefined {
  const counts = new Map<string, number>();
  for (const state of states) {
    const text = resetText(state);
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts].find(([, count]) => count > 1 && count > states.length / 2)?.[0];
}

function UpcomingList({
  label,
  upcoming,
}: {
  label: string;
  upcoming: readonly UpcomingBenefit[];
}) {
  return (
    <ul role="list" aria-label={label} className="mt-1 divide-y divide-line">
      {upcoming.map(({ card, benefit, startsOn }) => (
        <li key={`${card.id} ${benefit.id}`} className="flex min-h-11 flex-col justify-center py-2">
          <span className="font-medium">{benefit.name}</span>{' '}
          <span className="text-sm text-ink-muted">
            {card.label} · Starts {formatDay(startsOn)}
          </span>
        </li>
      ))}
    </ul>
  );
}
