// The household, its members and the cards they hold. Private data: it lives in the household's own storage.
import type {
  CardInstanceId,
  CardTemplateId,
  CategoryId,
  Cents,
  HouseholdId,
  IsoDate,
  IsoInstant,
  MemberId,
  PeriodKey,
  TimeZone,
} from './primitives.ts';
import type { LayoutConfig } from './layout.ts';

export interface HouseholdSettings {
  id: HouseholdId;
  name: string;
  /** Every period, reset date and all-day calendar date is worked out in this zone. */
  timezone: TimeZone;
  /** No annual fees are paid, so fees and keep-or-cancel verdicts stay hidden. A card can override it. */
  feeWaived: boolean;
  /** A general area for search links, such as a city or ZIP code. Never a street address. */
  homeArea?: string;
}

export interface Member {
  id: MemberId;
  /** First name only. */
  name: string;
  /** Position in filters and lists. */
  order: number;
}

/** Spend on one card in one period. */
export interface SpendCounter {
  cents: Cents;
  /** The day of the statement a member last set it from. Absent: only logged purchases so far. */
  asOf?: IsoDate;
  /** When they set it. Goes with `asOf`: a purchase logged before this moment is no longer counted on its own. */
  setAt?: IsoInstant;
}

/** Which of a card's spend counters a purchase or a statement is about. */
export type SpendCounterRef = { kind: 'signup_bonus' } | { kind: 'period'; periodKey: PeriodKey };

export interface SignupBonus {
  targetCents: Cents;
  spend: SpendCounter;
  deadline: IsoDate;
  completed: boolean;
  /** What it pays, in the member's words. */
  reward?: string;
}

/**
 * One account, one record: a companion card for another person is an entry in `carriedBy`, not a second instance.
 * Period-keyed maps reset themselves: a new period simply has no entry yet.
 */
export interface CardInstance {
  id: CardInstanceId;
  templateId: CardTemplateId;
  /** A generic name, such as `AMEX 1`. Never any part of the card number. */
  label: string;
  cardholderId: MemberId;
  /** Who has the card with them. Their cards come first in recommendations. */
  carriedBy: MemberId[];
  /** Who gets a per-person benefit. Absent: the cardholder only. */
  perCardholderMemberIds?: MemberId[];
  /** The holder is an authorized user on an account outside this household. */
  isAuthorizedUser: boolean;
  openDate: IsoDate;
  /** Any one renewal date: the cardmember year starts on its month and day every year. */
  renewalDate: IsoDate;
  /** Overrides the household's setting for this card. */
  feeWaived?: boolean;
  status: 'open' | 'closed';
  closedOn?: IsoDate;
  /** Products this account was before, oldest first. `until` is the last day under that template. */
  previousTemplates?: { templateId: CardTemplateId; until: IsoDate }[];
  signupBonus?: SignupBonus;
  /** Keyed by calendar year (`2027`) and cardmember year (`CY2027`), for spend-unlocked benefits. */
  spendByPeriod?: Record<PeriodKey, SpendCounter>;
  /** Rotating bonus categories switched on with the issuer, by quarter. */
  activatedQuarters?: Record<PeriodKey, boolean>;
  /** Rotating categories a member entered, for a quarter the catalog doesn't have yet or has differently. */
  rotatingCategories?: Record<PeriodKey, CategoryId[]>;
  /** Spend caps that are used up: rate id, then period. */
  capReached?: Record<string, Record<PeriodKey, boolean>>;
  /** What the member picked for a rate with `choice`, by rate id. */
  chosenCategories?: Record<string, CategoryId[]>;
  notes?: string;
}

/** One person's own settings. Only they change them; the Worker reads them to build the digest and the feed. */
export interface MemberPreferences {
  /** The member's id. */
  id: MemberId;
  themeId?: string;
  /** Absent: the default layout. */
  layout?: LayoutConfig;
  calendar: CalendarPreferences;
  push: PushPreferences;
}

export interface CalendarPreferences {
  /** Credit resets and voucher expirations. */
  includeResets: boolean;
  includeVouchers: boolean;
  /** Opt-in: whoever hosts the calendar fetches the feed, so these dates leave the household. */
  includeRenewals: boolean;
  includeSignupDeadlines: boolean;
}

export interface PushPreferences {
  /** The weekly digest. Each device also has its own on/off subscription, which the Worker keeps. */
  weeklyDigest: boolean;
}

export const DEFAULT_CALENDAR_PREFERENCES: CalendarPreferences = {
  includeResets: true,
  includeVouchers: true,
  includeRenewals: false,
  includeSignupDeadlines: false,
};

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = { weeklyDigest: true };
