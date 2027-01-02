// The spend counters that go with a claim.
import type {
  CardInstance,
  ClaimEvent,
  IsoDate,
  SpendApplied,
  SpendCounter,
  SpendCounterRef,
} from '../domain/index.ts';
import { periodOn } from '../periods/periods.ts';

/**
 * The counters a purchase on `date` adds to: the calendar year and the cardmember year, and the sign-up bonus while
 * it is open (not completed, `date` not after its deadline). One that was set from a statement of a later day is left
 * out: that statement has the purchase already.
 */
export function countersFor(card: CardInstance, date: IsoDate): SpendCounterRef[] {
  const counters: SpendCounterRef[] = [
    { kind: 'period', periodKey: periodOn('annual', date, card.renewalDate).key },
    { kind: 'period', periodKey: periodOn('cardmember_year', date, card.renewalDate).key },
  ];
  const bonus = card.signupBonus;
  if (bonus && !bonus.completed && date <= bonus.deadline) counters.push({ kind: 'signup_bonus' });
  return counters.filter((ref) => {
    const asOf = readCounter(card, ref)?.asOf;
    return asOf === undefined || asOf <= date;
  });
}

/** The same, in the form a claim stores. */
export function spendApplied(card: CardInstance, date: IsoDate, cents: number): SpendApplied {
  const counters = countersFor(card, date);
  return {
    cents,
    signupBonus: counters.some((c) => c.kind === 'signup_bonus'),
    periodKeys: counters.flatMap((c) => (c.kind === 'period' ? [c.periodKey] : [])),
  };
}

/** A counter's value now. A period nobody has logged in yet is `{ cents: 0 }`; no sign-up bonus is `null`. */
export function readCounter(card: CardInstance, ref: SpendCounterRef): SpendCounter | null {
  if (ref.kind === 'signup_bonus') return card.signupBonus?.spend ?? null;
  return card.spendByPeriod?.[ref.periodKey] ?? { cents: 0 };
}

/**
 * The counters from which undoing `claim` subtracts `claim.spend.cents`. A counter that was set from a statement
 * after the claim was logged is left alone: what the claim added to it is gone.
 */
export function spendToReverse(claim: ClaimEvent, card: CardInstance): SpendCounterRef[] {
  if (!claim.spend) return [];
  const added: SpendCounterRef[] = claim.spend.periodKeys.map((periodKey) => ({
    kind: 'period',
    periodKey,
  }));
  if (claim.spend.signupBonus) added.push({ kind: 'signup_bonus' });
  return added.filter((ref) => {
    const counter = readCounter(card, ref);
    return counter !== null && (counter.setAt === undefined || counter.setAt < claim.updatedAt);
  });
}

/**
 * The spend that a correction of `claim` may add: `spend` without the counters that were set from a statement since.
 * They have the purchase already, and the correction would count it twice.
 */
export function correctedSpend(
  claim: ClaimEvent,
  card: CardInstance,
  spend: SpendApplied,
): SpendApplied {
  const reversed = spendToReverse(claim, card);
  const settled = (claim.spend?.periodKeys ?? []).filter(
    (key) => !reversed.some((ref) => ref.kind === 'period' && ref.periodKey === key),
  );
  const bonusSettled =
    claim.spend?.signupBonus === true && !reversed.some((ref) => ref.kind === 'signup_bonus');
  return {
    cents: spend.cents,
    signupBonus: spend.signupBonus && !bonusSettled,
    periodKeys: spend.periodKeys.filter((key) => !settled.includes(key)),
  };
}
