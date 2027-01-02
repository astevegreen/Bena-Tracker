import { useState } from 'react';
import { formatDay } from '../../ledger-ui/text.ts';
import type { IsoDate } from '../../shared/domain/index.ts';
import { Button, Card, Chip, EmptyState, formatMoney, Progress, Skeleton } from '../../ui/index.ts';
import type { SpendGoal } from './goals.ts';
import { StatementSheet } from './statement-sheet.tsx';

function GoalRow({
  goal,
  today,
  onUpdate,
}: {
  goal: SpendGoal;
  today: IsoDate;
  onUpdate: () => void;
}) {
  const { card, kind, name, spentCents, targetCents, asOf, deadline } = goal;
  const label = `${card.label}, ${kind === 'bonus' ? 'sign-up bonus' : name}`;
  const met = spentCents >= targetCents;
  return (
    <li className="grid gap-1.5 py-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 wrap-break-word">
          <p className="font-medium">
            {card.label} · {kind === 'bonus' ? 'Sign-up bonus' : name}
          </p>
          {kind === 'bonus' && name !== 'Sign-up bonus' ? (
            <p className="text-sm text-ink-muted">{name}</p>
          ) : null}
        </div>
        {met ? <Chip tone="positive">Target reached</Chip> : null}
      </div>
      <Progress value={spentCents} max={targetCents} label={`${label}: spend so far`} />
      <p className="text-sm">
        {formatMoney(spentCents)} of {formatMoney(targetCents)}{' '}
        {asOf ? `as of ${formatDay(asOf, today)}` : 'logged so far'}
      </p>
      <p className="text-sm text-ink-muted">
        {met
          ? `Purchases count through ${formatDay(deadline, today)}`
          : `${formatMoney(targetCents - spentCents)} to go by ${formatDay(deadline, today)}`}
      </p>
      <div className="flex justify-end py-1">
        <Button size="sm" aria-label={`Update from statement: ${label}`} onClick={onUpdate}>
          Update from statement
        </Button>
      </div>
    </li>
  );
}

export function ProgressSection({
  goals,
  unlocksUnread,
  today,
}: {
  /** `undefined`: still loading. */
  goals: readonly SpendGoal[] | undefined;
  /** The credits couldn't be read, so no unlock is listed. */
  unlocksUnread: boolean;
  today: IsoDate;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const goal = goals?.find((other) => other.key === editing);
  return (
    <Card title="Spend progress">
      {goals === undefined ? (
        <Skeleton />
      ) : goals.length === 0 && !unlocksUnread ? (
        <EmptyState title="No bonus or spend target is in progress">
          Add a sign-up bonus on a card to follow it here.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {goals.map((each) => (
            <GoalRow
              key={each.key}
              goal={each}
              today={today}
              onUpdate={() => setEditing(each.key)}
            />
          ))}
        </ul>
      )}
      {unlocksUnread ? (
        <p className="text-sm text-ink-muted">Spend-unlocked credits can’t be read.</p>
      ) : null}
      {goal ? <StatementSheet goal={goal} today={today} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}
