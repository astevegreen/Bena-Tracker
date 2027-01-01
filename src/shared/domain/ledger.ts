// The append-only ledger. An event is never edited or deleted: undoing one appends another.
import type {
  BenefitId,
  CardInstanceId,
  Cents,
  EventId,
  IsoDate,
  IsoInstant,
  MemberId,
  PeriodKey,
} from './primitives.ts';

/** Which benefit, in which period, and for whom. Events that share all four add up. */
export interface ClaimTarget {
  cardInstanceId: CardInstanceId;
  benefitId: BenefitId;
  /** Set exactly when the benefit is per person. */
  memberId?: MemberId;
  periodKey: PeriodKey;
}

/** The purchase behind a claim, and the counters it was added to, so undoing it can subtract the same. */
export interface SpendApplied {
  cents: Cents;
  signupBonus: boolean;
  /** Keys of `CardInstance.spendByPeriod`. */
  periodKeys: PeriodKey[];
}

interface EventBase extends ClaimTarget {
  /** Made by the client, so a retry can't log twice. */
  eventId: EventId;
  /**
   * The day the benefit was used, in the household's timezone. A void copies its claim's day, so a query by day
   * returns both or neither.
   */
  claimedOn: IsoDate;
  /** Who wrote the event: always the signed-in member. */
  updatedBy: MemberId;
  updatedAt: IsoInstant;
  /** Only on an event restored from a backup by someone else: who logged it first. */
  originalUpdatedBy?: MemberId;
}

export interface ClaimEvent extends EventBase {
  type: 'claim';
  /** 0 for a benefit without a dollar value. */
  amountCents: Cents;
  /** `pending`: bought, but not credited yet, so it may still post in the next period. */
  status: 'claimed' | 'pending';
  spend?: SpendApplied;
  notes?: string;
  externalUrl?: string;
}

/** Cancels one claim. A void of a void does nothing: to bring a claim back, log it again. */
export interface VoidEvent extends EventBase {
  type: 'void';
  voidsEventId: EventId;
}

export type LedgerEvent = ClaimEvent | VoidEvent;

/** What a caller gives to log a claim. The repository adds the author, the time and, when absent, the id. */
export type ClaimDraft = Omit<
  ClaimEvent,
  'type' | 'eventId' | 'updatedBy' | 'updatedAt' | 'originalUpdatedBy'
> & {
  /** Set it to make logging idempotent, as when confirming a capture. */
  eventId?: EventId;
};
