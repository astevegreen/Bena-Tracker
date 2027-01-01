// The spend counters that go with a claim.
import type {
  CardInstance,
  ClaimEvent,
  IsoDate,
  SpendApplied,
  SpendCounter,
  SpendCounterRef,
} from '../domain/index.ts';

const todo = (): never => {
  throw new Error('not written yet');
};

/**
 * The counters a purchase on `date` adds to: the calendar year and the cardmember year always, and the sign-up
 * bonus while it is open (not completed, `date` not after its deadline).
 */
export function countersFor(_card: CardInstance, _date: IsoDate): SpendCounterRef[] {
  return todo();
}

/** The same, in the form a claim stores. */
export function spendApplied(_card: CardInstance, _date: IsoDate, _cents: number): SpendApplied {
  return todo();
}

/** A counter's value now. A period nobody has logged in yet is `{ cents: 0 }`; no sign-up bonus is `null`. */
export function readCounter(_card: CardInstance, _ref: SpendCounterRef): SpendCounter | null {
  return todo();
}

/**
 * The counters from which undoing `claim` subtracts `claim.spend.cents`. A counter set from a statement after the
 * claim was made is left alone: the statement already tells what was really spent. `asOf` is a day, so a statement
 * of the claim's own day counts as after it.
 */
export function spendToReverse(_claim: ClaimEvent, _card: CardInstance): SpendCounterRef[] {
  return todo();
}
