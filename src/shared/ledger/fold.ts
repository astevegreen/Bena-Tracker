// The one reading of the ledger, used by the app and the Worker. It depends only on which events there are: not on
// their order, and not on how often one arrives.
import type { Cents, ClaimEvent, ClaimTarget, EventId, LedgerEvent } from '../domain/index.ts';

const todo = (): never => {
  throw new Error('not written yet');
};

/** Events with the same key add up. Two targets have the same key exactly when all four fields match. */
export function claimGroupKey(_target: ClaimTarget): string {
  return todo();
}

export interface ClaimGroup extends ClaimTarget {
  key: string;
  claimedCents: Cents;
  pendingCents: Cents;
  /** Oldest first: by day, then time written, then id. Never empty. */
  claims: ClaimEvent[];
}

export interface LedgerFold {
  /** Claims that no void cancels, in the same order. */
  claims: ClaimEvent[];
  voidedIds: ReadonlySet<EventId>;
  groups: ReadonlyMap<string, ClaimGroup>;
}

/**
 * Rules: one event per id (if two differ, the one whose canonical JSON sorts first, so every device picks the same);
 * a void cancels the claim it names, wherever it is in the list; a void of a void, or of an unknown id, does nothing.
 */
export function foldLedger(_events: Iterable<LedgerEvent>): LedgerFold {
  return todo();
}
