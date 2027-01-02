import { useState } from 'react';
import { useClaims } from '../data/claims.ts';
import { useBenefitStates, useToday } from '../data/hooks.ts';
import type { Live } from '../data/live.ts';
import type { ClaimEvent } from '../shared/domain/index.ts';
import type { BenefitState } from '../shared/ledger/states.ts';
import { isInPeriod } from './benefits.ts';

/**
 * `useBenefitStates` for a screen with sheets. A new day loads the states again; until they are there, this keeps
 * the last ones, so that an open sheet and what is typed in it outlive midnight.
 */
export function useCreditStates(): Live<readonly BenefitState[]> {
  const live = useBenefitStates();
  const [last, setLast] = useState(live);
  if (live.status === 'ready' && live !== last) setLast(live);
  return live.status === 'loading' && last.status === 'ready' ? last : live;
}

/**
 * Logs all that is left, today. `null` while that can't be done: around midnight a state may be of the period that
 * has just ended, and what was left of it is not what is left of the new one.
 */
export function useLogAll(state: BenefitState): (() => ClaimEvent) | null {
  const claims = useClaims();
  const today = useToday().value;
  if (!claims || !today || !isInPeriod(state, today)) return null;
  return () => claims.log(state, { claimedOn: today });
}
