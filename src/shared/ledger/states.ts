// What is left of every benefit: the answer the credit widgets, the which-card ranking and the Worker's reminders
// all read.
import type {
  BenefitDefinition,
  CardInstance,
  CardTemplate,
  Catalog,
  Cents,
  ClaimDraft,
  ClaimEvent,
  IsoDate,
  MemberId,
  SpendApplied,
} from '../domain/index.ts';
import type { PeriodWindow } from '../periods/periods.ts';
import type { LedgerFold } from './fold.ts';

const todo = (): never => {
  throw new Error('not written yet');
};

/**
 * - `locked`: its spend threshold isn't met
 * - `available`: nothing logged
 * - `partial`: some of the value is left
 * - `pending`: nothing is left, and part of it hasn't posted
 * - `claimed`: used up, or claimed once for a benefit without a dollar value
 */
export type BenefitStatus = 'locked' | 'available' | 'partial' | 'pending' | 'claimed';

export interface BenefitState {
  /** The claim group's key: stable, unique in the list. */
  key: string;
  card: CardInstance;
  template: CardTemplate;
  /** The version in force. */
  benefit: BenefitDefinition;
  /** Whose it is, for a per-person benefit. */
  memberId?: MemberId;
  /**
   * The current period. It ends early, with no reset, when the benefit itself ends and no later version follows.
   * For `multi_year`: once claimed, from the first claim in the window to the day before `everyYears` after the last
   * one; before that, a window opening today with no end. For `one_time`: no end and no reset.
   */
  period: PeriodWindow;
  valueCents: Cents | null;
  claimedCents: Cents;
  pendingCents: Cents;
  /** Never below 0. `null` with no dollar value. */
  remainingCents: Cents | null;
  status: BenefitStatus;
  /** Present when the benefit has a spend threshold. */
  unlock?: { neededCents: Cents; spentCents: Cents };
  /** The live claims of this period, oldest first. */
  claims: ClaimEvent[];
}

export interface BenefitStateInput {
  cards: readonly CardInstance[];
  catalog: Pick<Catalog, 'cards'>;
  /** Must include all years for `multi_year` and `one_time` benefits (`Ledger.ofBenefit`). */
  ledger: LedgerFold;
  today: IsoDate;
}

/**
 * One state per benefit in force today, per open card, per person where it is per person. In card order, then the
 * template's order. A card whose template isn't in the catalog is skipped.
 */
export function benefitStates(_input: BenefitStateInput): BenefitState[] {
  return todo();
}

/** The `multi_year` and `one_time` benefits of open cards: the ones whose older events must be fetched. */
export function longLivedBenefits(
  _cards: readonly CardInstance[],
  _catalog: Pick<Catalog, 'cards'>,
  _today: IsoDate,
): { cardInstanceId: string; benefitId: string }[] {
  return todo();
}

export interface ClaimInput {
  /** Absent: everything that is left. */
  amountCents?: Cents;
  status?: 'claimed' | 'pending';
  /** The day it was used. The claim lands in the period that day falls in. */
  claimedOn: IsoDate;
  spend?: SpendApplied;
  notes?: string;
  externalUrl?: string;
  eventId?: string;
}

/** The ledger entry for using a benefit. */
export function draftClaim(_state: BenefitState, _input: ClaimInput): ClaimDraft {
  return todo();
}
