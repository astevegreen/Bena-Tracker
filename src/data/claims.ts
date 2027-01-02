import { useMemo } from 'react';
import type { ClaimEvent } from '../shared/domain/index.ts';
import { draftClaim, type BenefitState, type ClaimInput } from '../shared/ledger/states.ts';
import { formatMoney, useToast } from '../ui/index.ts';
import { useRepository, useToday } from './hooks.ts';
import type { Logged } from './repository.ts';

export interface ClaimActions {
  /** Logs a claim and offers Undo. By default: everything that is left, used today. */
  log(state: BenefitState, input?: Partial<ClaimInput>): ClaimEvent;
  /** Takes a claim back. */
  undo(claim: ClaimEvent): void;
  /** Corrects a claim: the old one is voided and the new one logged, together. Undo takes back the new one. */
  replace(claim: ClaimEvent, state: BenefitState, input: Partial<ClaimInput>): ClaimEvent;
}

/** Logging and undoing, each with its toast. `null` until the household's day is known. */
export function useClaims(): ClaimActions | null {
  const { ledger } = useRepository();
  const toast = useToast();
  const today = useToday().value;
  return useMemo(() => {
    if (today === undefined) return null;
    const save = ({ saved }: Logged, failure: string) => {
      saved.catch(() => toast.show({ message: failure }));
    };
    const undo = (claim: ClaimEvent) => {
      save(ledger.void(claim), 'That could not be undone.');
    };
    const offerUndo = (claim: ClaimEvent, name: string) => {
      const amount = claim.amountCents > 0 ? ` ${formatMoney(claim.amountCents)}` : '';
      toast.show({
        message: `Logged${amount} · ${name}`,
        action: {
          label: 'Undo',
          onAction: () => {
            undo(claim);
          },
        },
      });
      return claim;
    };
    return {
      undo,
      log: (state, input) => {
        const logged = ledger.append(draftClaim(state, { claimedOn: today, ...input }));
        save(logged, 'That could not be saved.');
        return offerUndo(logged.event, state.benefit.name);
      },
      replace: (claim, state, input) => {
        const draft = draftClaim(state, { claimedOn: claim.claimedOn, ...input });
        const logged = ledger.replace(claim, draft);
        save(logged, 'That could not be saved.');
        return offerUndo(logged.event, state.benefit.name);
      },
    };
  }, [ledger, toast, today]);
}
