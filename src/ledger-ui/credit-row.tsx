import { useRef } from 'react';
import type { BenefitState } from '../shared/ledger/states.ts';
import { formatMoney, Progress } from '../ui/index.ts';
import { cx } from '../ui/cx.ts';
import { CheckIcon } from '../ui/icons/check.tsx';
import { canLog } from './benefits.ts';
import { useMemberName } from './member-name.ts';
import { amountText, resetText, unlockText } from './text.ts';
import { useLogAll } from './use-credit-states.ts';

export interface CreditRowProps {
  state: BenefitState;
  /** A tap on the row, and on the check mark of a credit that is used. */
  onOpen: (state: BenefitState) => void;
  /** What a heading above already says, such as `Resets Apr 1`: a row that says the same leaves it out. */
  reset?: string | undefined;
}

/**
 * One credit: what it is, whose, how much is left, and a button that logs all of it in one tap. Inside a list use
 * `CreditList`, which also brings the sheets.
 */
export function CreditRow({ state, onOpen, reset }: CreditRowProps) {
  const memberName = useMemberName();
  const { benefit, card, status, unlock, valueCents, claimedCents, pendingCents } = state;
  const owner = [card.label, memberName(state.memberId)].filter(Boolean).join(' · ');
  const resets = resetText(state);
  const quiet = status === 'claimed' || status === 'locked';
  const locked = status === 'locked' && unlock;

  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            onOpen(state);
          }}
          className="flex min-h-11 w-full cursor-pointer flex-col justify-center rounded-lg py-1 text-left"
        >
          <span className="font-medium wrap-break-word">{benefit.name}</span>{' '}
          <span className={cx('tabular-nums', quiet && 'text-ink-muted')}>{amountText(state)}</span>{' '}
          <span className="text-sm text-ink-muted">
            {resets === reset ? owner : `${owner} · ${resets}`}
          </span>{' '}
          {locked ? <span className="text-sm text-ink-muted">{unlockText(locked)}</span> : null}
        </button>
        {/* The button's text says the same, so the bar is for the eye alone. */}
        {locked ? (
          <Bar value={locked.spentCents} max={locked.neededCents} />
        ) : status === 'partial' ? (
          <Bar value={claimedCents + pendingCents} max={valueCents ?? 0} />
        ) : null}
      </div>
      <CheckOff state={state} owner={owner} onOpen={onOpen} />
    </div>
  );
}

const Bar = ({ value, max }: { value: number; max: number }) => (
  <div aria-hidden="true" className="pb-1">
    <Progress value={value} max={max} label="Used" />
  </div>
);

function CheckOff({
  state,
  owner,
  onOpen,
}: {
  state: BenefitState;
  owner: string;
  onOpen: (state: BenefitState) => void;
}) {
  const logAll = useLogAll(state);
  const logged = useRef<BenefitState | null>(null);
  const { benefit, status, remainingCents } = state;
  const open = canLog(state);
  const used = status === 'claimed' || status === 'pending';
  // Locked, or a month worth nothing: there is nothing to check off.
  if (!open && !used) return null;

  const name = `${benefit.name}, ${owner}`;
  const what = remainingCents === null ? 'Mark as used' : `Log ${formatMoney(remainingCents)}`;
  // One button in both states, so that focus stays on it after the tap.
  return (
    <button
      type="button"
      disabled={open && !logAll}
      aria-haspopup={open ? undefined : 'dialog'}
      aria-label={open ? `${what}: ${name}` : `${amountText(state)}: ${name}. Show entries`}
      onClick={() => {
        if (!open) {
          onOpen(state);
          return;
        }
        // A second tap before the state has changed would log the same credit twice.
        if (logged.current === state) return;
        logged.current = state;
        logAll?.();
      }}
      className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={cx(
          'flex size-7 items-center justify-center rounded-full border-2',
          status === 'claimed' && 'border-accent bg-accent text-on-accent',
          status === 'pending' && 'border-dashed border-accent text-accent-text',
          open && 'border-line-strong',
        )}
      >
        {used ? <CheckIcon className="size-5" /> : null}
      </span>
    </button>
  );
}
