// The ledger entries of one credit, each with what can be done about it.
import { useRef } from 'react';
import { useClaims } from '../data/claims.ts';
import { useCatalog, useToday } from '../data/hooks.ts';
import type { ClaimEvent, LedgerEvent } from '../shared/domain/index.ts';
import { foldLedger } from '../shared/ledger/fold.ts';
import { correctedSpend } from '../shared/ledger/spend.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { Button, Chip, formatMoney, Skeleton, useToast } from '../ui/index.ts';
import { stateOnDay, useBenefitEvents } from './benefits.ts';
import { useMemberName } from './member-name.ts';
import { formatDay, periodText } from './text.ts';
import { isWebAddress } from './web-address.ts';

interface EntryProps {
  onCorrect: (claim: ClaimEvent) => void;
  /** After an entry was undone or replaced. */
  onChanged: () => void;
}

interface ListProps extends EntryProps {
  /** The credit in the period that the entry belongs to, so that logging it anew keeps it there. */
  stateFor: (claim: ClaimEvent) => BenefitState;
}

export function EntryList({ claims, ...props }: ListProps & { claims: readonly ClaimEvent[] }) {
  return (
    <ul role="list" className="divide-y divide-line">
      {claims.map((claim) => (
        <li key={claim.eventId} className="py-2">
          <Facts claim={claim} />
          <Actions claim={claim} {...props} />
        </li>
      ))}
    </ul>
  );
}

const amountOf = (claim: ClaimEvent) =>
  claim.amountCents > 0 ? formatMoney(claim.amountCents) : 'Used';

function Facts({ claim, undone = false }: { claim: ClaimEvent; undone?: boolean }) {
  const memberName = useMemberName();
  const by = memberName(claim.originalUpdatedBy ?? claim.updatedBy);
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-2">
        <span className="font-medium tabular-nums">{amountOf(claim)}</span>
        <span className="text-ink-muted">
          {[formatDay(claim.claimedOn), by && `logged by ${by}`].filter(Boolean).join(' · ')}
        </span>
        {undone ? <Chip>Undone</Chip> : claim.status === 'pending' ? <Chip>Pending</Chip> : null}
      </p>
      {claim.notes ? <p className="wrap-break-word">{claim.notes}</p> : null}
      {claim.externalUrl && isWebAddress(claim.externalUrl) ? (
        <a
          href={claim.externalUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center text-accent-text underline"
        >
          Open link
        </a>
      ) : null}
    </>
  );
}

function Actions({ claim, stateFor, onCorrect, onChanged }: ListProps & { claim: ClaimEvent }) {
  const claims = useClaims();
  const toast = useToast();
  const which = `${amountOf(claim)}, ${formatDay(claim.claimedOn)}`;

  // A second tap before the entry is gone would replace it twice.
  const done = useRef(false);

  const undo = () => {
    if (!claims || done.current) return;
    done.current = true;
    const state = stateFor(claim);
    claims.undo(claim);
    onChanged();
    const { amountCents, status, claimedOn, spend, notes, externalUrl } = claim;
    toast.show({
      message: `Undone: ${which}`,
      action: {
        label: 'Log again',
        onAction: () =>
          claims.log(state, {
            amountCents,
            status,
            claimedOn,
            // Only what undoing it took away.
            ...(spend && { spend: correctedSpend(claim, state.card, spend) }),
            ...(notes !== undefined && { notes }),
            ...(externalUrl !== undefined && { externalUrl }),
          }),
      },
    });
  };

  return (
    <div className="-ml-3 flex flex-wrap gap-x-1">
      {claim.status === 'pending' ? (
        <Button
          variant="quiet"
          size="sm"
          disabled={!claims}
          aria-label={`Mark as credited: ${which}`}
          onClick={() => {
            if (!claims || done.current) return;
            done.current = true;
            claims.replace(claim, stateFor(claim), { status: 'claimed' });
            onChanged();
          }}
        >
          Mark as credited
        </Button>
      ) : null}
      <Button
        variant="quiet"
        size="sm"
        aria-label={`Correct: ${which}`}
        onClick={() => {
          onCorrect(claim);
        }}
      >
        Correct
      </Button>
      <Button
        variant="quiet"
        size="sm"
        disabled={!claims}
        aria-label={`Undo: ${which}`}
        onClick={undo}
      >
        Undo
      </Button>
    </div>
  );
}

/** What was logged in other periods, newest first, and what was undone. Folded until asked for. */
export function EarlierEntries({ state, ...props }: EntryProps & { state: BenefitState }) {
  const events = useBenefitEvents(state);
  const catalog = useCatalog();
  const today = useToday().value;
  if (events.status === 'loading') return <Skeleton lines={1} />;
  if (events.status === 'error') {
    return <p className="py-2 text-ink-muted">The earlier entries can’t be read.</p>;
  }
  const { earlier, undone } = sortOut(state, events.value);
  const stateFor = (claim: ClaimEvent) =>
    (today &&
      stateOnDay({
        state,
        date: claim.claimedOn,
        today,
        events: events.value,
        catalog,
        without: claim.eventId,
      })) ||
    state;
  const count = earlier.reduce((sum, { claims }) => sum + claims.length, 0);
  return (
    <>
      {count > 0 ? (
        <Folded title={`Earlier entries (${count})`}>
          {earlier.map(({ key, claims }) => (
            <section key={key} className="pt-2">
              <h3 className="text-sm text-ink-muted">{periodText(key, state.card.renewalDate)}</h3>
              <EntryList claims={claims} stateFor={stateFor} {...props} />
            </section>
          ))}
        </Folded>
      ) : null}
      {undone.length > 0 ? (
        <Folded title={`Undone entries (${undone.length})`}>
          <ul role="list" className="divide-y divide-line">
            {undone.map((claim) => (
              <li key={claim.eventId} className="py-2">
                <Facts claim={claim} undone />
              </li>
            ))}
          </ul>
        </Folded>
      ) : null}
    </>
  );
}

const Folded = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <details className="border-t border-line">
    <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{title}</summary>
    {children}
  </details>
);

function sortOut(state: BenefitState, events: readonly LedgerEvent[]) {
  const mine = events.filter((event) => event.memberId === state.memberId);
  const { groups, voidedIds } = foldLedger(mine);
  const current = new Set(state.claims.map((claim) => claim.eventId));
  const earlier = [...groups.values()]
    .map(({ key: _, periodKey, claims }) => ({
      key: periodKey,
      claims: claims.filter((claim) => !current.has(claim.eventId)).toReversed(),
    }))
    .filter(({ claims }) => claims.length > 0)
    .toSorted((a, b) => newest(b.claims).localeCompare(newest(a.claims)));
  const undone = new Map<string, ClaimEvent>();
  for (const event of mine) {
    if (event.type === 'claim' && voidedIds.has(event.eventId)) undone.set(event.eventId, event);
  }
  return {
    earlier,
    undone: [...undone.values()].toSorted((a, b) => b.claimedOn.localeCompare(a.claimedOn)),
  };
}

const newest = (claims: readonly ClaimEvent[]) => claims[0]?.claimedOn ?? '';
