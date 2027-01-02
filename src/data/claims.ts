import { useMemo } from 'react';
import type { CardInstance, ClaimDraft, ClaimEvent } from '../shared/domain/index.ts';
import { correctedSpend, spendApplied } from '../shared/ledger/spend.ts';
import { draftClaim, type BenefitState, type ClaimInput } from '../shared/ledger/states.ts';
import { formatMoney, useToast } from '../ui/index.ts';
import { useRepository, useToday } from './hooks.ts';
import type { Ledger, Logged } from './repository.ts';

const UNDO_FAILED = 'That could not be undone.';

export interface ClaimActions {
  /** Logs a claim and offers Undo. By default: everything that is left, used today. */
  log(state: BenefitState, input?: Partial<ClaimInput>): ClaimEvent;
  /** Takes a claim back. */
  undo(claim: ClaimEvent): void;
  /**
   * Corrects a claim: the old one is voided and the new one logged, together. What `input` doesn't name stays as it
   * was in `claim`, its purchase included. Undo puts the old one back in place of the new one.
   */
  replace(claim: ClaimEvent, state: BenefitState, input: Partial<ClaimInput>): ClaimEvent;
}

/** The claim as it was. On another day its purchase counts in that day's years. */
function correctionOf(
  claim: ClaimEvent,
  { card }: BenefitState,
  { claimedOn = claim.claimedOn }: Partial<ClaimInput>,
): ClaimInput {
  const { amountCents, status, notes, externalUrl } = claim;
  let { spend } = claim;
  if (spend && claimedOn !== claim.claimedOn) {
    const moved = spendApplied(card, claimedOn, spend.cents);
    // It may have helped to complete the sign-up bonus, which `spendApplied` no longer adds to.
    const bonus = card.signupBonus;
    const stays = spend.signupBonus && bonus !== undefined && claimedOn <= bonus.deadline;
    spend = { ...moved, signupBonus: moved.signupBonus || stays };
  }
  return {
    amountCents,
    status,
    claimedOn,
    ...(spend && { spend }),
    ...(notes !== undefined && { notes }),
    ...(externalUrl !== undefined && { externalUrl }),
  };
}

/**
 * What logs a corrected claim again, in the period it had. `card` is the card before the correction: a counter that
 * was set from a statement by then kept the purchase, so it isn't added to that one again.
 */
async function draftOfStored(
  ledger: Ledger,
  { eventId, claimedOn }: ClaimEvent,
  card: CardInstance,
): Promise<ClaimDraft> {
  // From the ledger, since a form corrects a claim without the words that it lets people clear.
  const stored = (await ledger.between(claimedOn, claimedOn)).find((e) => e.eventId === eventId);
  if (stored?.type !== 'claim') throw new Error('The corrected claim is not in the ledger.');
  const {
    type: _type,
    eventId: _eventId,
    updatedBy: _updatedBy,
    updatedAt: _updatedAt,
    originalUpdatedBy: _originalUpdatedBy,
    ...draft
  } = stored;
  const { spend } = stored;
  return { ...draft, ...(spend && { spend: correctedSpend(stored, card, spend) }) };
}

/** Logging and undoing, each with its toast. `null` until the household's day is known. */
export function useClaims(): ClaimActions | null {
  const { ledger } = useRepository();
  const toast = useToast();
  const today = useToday().value;
  return useMemo(() => {
    if (today === undefined) return null;
    const save = ({ saved }: Pick<Logged, 'saved'>, failure: string) => {
      saved.catch(() => toast.show({ message: failure }));
    };
    const undo = (claim: ClaimEvent) => {
      save(ledger.void(claim), UNDO_FAILED);
    };
    const offerUndo = (claim: ClaimEvent, name: string, onUndo: () => void) => {
      const amount = claim.amountCents > 0 ? ` ${formatMoney(claim.amountCents)}` : '';
      toast.show({
        message: `Logged${amount} · ${name}`,
        action: {
          label: 'Undo',
          onAction: onUndo,
        },
      });
      return claim;
    };
    return {
      undo,
      log: (state, input) => {
        const logged = ledger.append(draftClaim(state, { claimedOn: today, ...input }));
        save(logged, 'That could not be saved.');
        return offerUndo(logged.event, state.benefit.name, () => {
          undo(logged.event);
        });
      },
      replace: (claim, state, input) => {
        const draft = draftClaim(state, { ...correctionOf(claim, state, input), ...input });
        const logged = ledger.replace(claim, draft);
        save(logged, 'That could not be saved.');
        return offerUndo(logged.event, state.benefit.name, () => {
          const saved = draftOfStored(ledger, claim, state.card).then(
            (old) => ledger.replace(logged.event, old).saved,
          );
          save({ saved }, UNDO_FAILED);
        });
      },
    };
  }, [ledger, toast, today]);
}
