// Things a household keeps next to its cards: vouchers, offers, restaurants and enrollments.
import type {
  CardInstanceId,
  CategoryId,
  Cents,
  IsoDate,
  IsoInstant,
  MemberId,
} from './primitives.ts';

/** An issued perk with its own expiration date. Never holds a redemption code or a certificate number. */
export interface Voucher {
  id: string;
  kind: 'free_night' | 'companion' | 'travel_credit' | 'other';
  /** Who issued it: an airline or hotel programme, or an issuer. */
  program: string;
  description: string;
  /** Absent: no dollar value, so it is counted and never summed. */
  valueCents?: Cents;
  cardInstanceId?: CardInstanceId;
  /** Whose it is. Absent: the household's. */
  memberId?: MemberId;
  issuedOn: IsoDate;
  /** The last day it can be used. */
  expiresOn: IsoDate;
  redeemed: boolean;
  redeemedOn?: IsoDate;
  notes?: string;
}

/** A merchant offer added to one card. Expired ones are found by date, not by a stored state. */
export interface TargetedOffer {
  id: string;
  cardInstanceId: CardInstanceId;
  merchant: string;
  /** What must be spent to get the reward. 0: any amount. */
  minSpendCents: Cents;
  rewardCents: Cents;
  /** The last day it can be used. */
  expiresOn: IsoDate;
  status: 'added' | 'redeemed';
  redeemedOn?: IsoDate;
  categoryIds?: CategoryId[];
  notes?: string;
}

/** A restaurant that someone in the household confirmed. Shared. */
export interface DiningSpot {
  id: string;
  name: string;
  city: string;
  /** The booking programme it belongs to, such as `resy` or `opentable`. */
  program: string;
  cuisine?: string;
  url?: string;
  verifiedOn?: IsoDate;
  addedBy: MemberId;
  notes?: string;
}

/** One person's AI restaurant search. Its terms allow showing it only to who asked, so it is never shared. */
export interface PersonalDiningSearch {
  id: string;
  query: { city: string; program?: string; wish?: string };
  results: { name: string; summary: string; url?: string }[];
  /** The attribution the search provider requires next to the results, as it was returned. */
  attributionHtml: string;
  searchedAt: IsoInstant;
}

/** Whether a member has signed up for something a card offers. Never holds a membership number. */
export interface Enrollment {
  id: string;
  memberId: MemberId;
  /** Absent: not through a card. */
  cardInstanceId?: CardInstanceId;
  /** What `targetId` names: a loyalty programme, or a perk or benefit of the card. */
  kind: 'loyalty' | 'perk' | 'benefit';
  targetId: string;
  state: 'enrolled' | 'needs_enrollment';
  /** For a loyalty programme: the current tier. */
  tier?: string;
  expiresOn?: IsoDate;
  notes?: string;
}

/** A phrase the household has looked up, and what it means, so the next lookup needs no network. */
export interface LearnedAlias {
  /** The normalised phrase (`normalizePhrase` in `src/shared/domain/aliases.ts`). */
  id: string;
  categoryIds: CategoryId[];
  /** A member's correction is never replaced by a model's answer. */
  source: 'ai' | 'member';
  lastUsedOn: IsoDate;
}
