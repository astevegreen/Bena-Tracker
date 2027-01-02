import { useId, useRef } from 'react';
import { useClaims } from '../data/claims.ts';
import type { ClaimEvent } from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { Button, formatMoney, Progress, Sheet } from '../ui/index.ts';
import { canLog } from './benefits.ts';
import { EarlierEntries, EntryList } from './entries.tsx';
import { useMemberName } from './member-name.ts';
import { amountText, frequencyText, periodText, resetText, unlockText } from './text.ts';

export interface BenefitSheetProps {
  state: BenefitState;
  onClose: () => void;
  /** Asks for the form, to log another amount or day. */
  onAmount: () => void;
  /** Asks for the form, to correct an entry. */
  onCorrect: (claim: ClaimEvent) => void;
}

/** One credit in full: what is left, how to use it, and every entry. Mount it to open it. */
export function BenefitSheet({ state, onClose, onAmount, onCorrect }: BenefitSheetProps) {
  const claims = useClaims();
  const memberName = useMemberName();
  const headingId = useId();
  const entriesHeading = useRef<HTMLHeadingElement>(null);
  const { benefit, card, template, period, status, unlock, valueCents, remainingCents } = state;
  const open = canLog(state);
  const used = state.claimedCents + state.pendingCents;
  const resets = resetText(state);
  const often = frequencyText(benefit);
  const rolling = benefit.frequency === 'multi_year' || benefit.frequency === 'one_time';

  const entryProps = {
    onCorrect,
    // The button that was tapped goes away with its entry.
    onChanged: () => {
      entriesHeading.current?.focus();
    },
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={benefit.name}
      footer={
        status === 'locked' ? null : (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={onAmount}>
              {open && valueCents !== null ? 'Other amount' : 'Another day'}
            </Button>
            {open ? (
              <Button
                variant="primary"
                className="flex-1"
                disabled={!claims}
                onClick={() => {
                  claims?.log(state);
                  onClose();
                }}
              >
                {remainingCents === null ? 'Mark as used' : `Log ${formatMoney(remainingCents)}`}
              </Button>
            ) : null}
          </div>
        )
      }
    >
      <div className="grid gap-4">
        <div>
          <p className="text-ink-muted">
            {[card.label, template.name, memberName(state.memberId)].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-2 text-xl font-semibold tabular-nums">{amountText(state)}</p>
          {valueCents !== null && used > 0 ? (
            <div className="my-2">
              <Progress
                value={used}
                max={valueCents}
                label={`${formatMoney(used)} of ${formatMoney(valueCents)} logged`}
              />
            </div>
          ) : null}
          <p className="text-ink-muted">{resets === often ? often : `${often} · ${resets}`}</p>
        </div>

        {unlock ? (
          <div className="grid gap-2">
            <p>{unlockText(unlock)}</p>
            <Progress value={unlock.spentCents} max={unlock.neededCents} label="Spend so far" />
            <p className="text-sm text-ink-muted">
              Spend counts the purchases logged here and the amounts set from a statement.
            </p>
          </div>
        ) : null}

        {benefit.howTo ? <p>{benefit.howTo}</p> : null}
        {benefit.enrollment?.required ? (
          <p>
            <span className="font-medium">Enrollment needed.</span>{' '}
            {benefit.enrollment.instructions}
          </p>
        ) : null}

        <section aria-labelledby={headingId}>
          <h2
            id={headingId}
            ref={entriesHeading}
            tabIndex={-1}
            className="font-semibold outline-none"
          >
            {rolling ? 'Entries' : `Entries, ${periodText(period.key, card.renewalDate)}`}
          </h2>
          {state.claims.length > 0 ? (
            <EntryList claims={state.claims} stateFor={() => state} {...entryProps} />
          ) : (
            <p className="py-2 text-ink-muted">Nothing logged</p>
          )}
          <EarlierEntries state={state} {...entryProps} />
        </section>
      </div>
    </Sheet>
  );
}
