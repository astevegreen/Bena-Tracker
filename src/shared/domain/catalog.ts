// Public card facts: the shape of the JSON under `catalog/`. Nothing here belongs to a household.
import type {
  BenefitId,
  CardTemplateId,
  CategoryId,
  Cents,
  CurrencyId,
  IsoDate,
  PeriodKey,
} from './primitives.ts';

export type Frequency =
  | 'monthly'
  | 'quarterly'
  | 'semi_annual'
  | 'annual'
  | 'cardmember_year'
  | 'multi_year'
  | 'one_time';

/** What kind of benefit it is: the tag that later comparisons group by. */
export type BenefitCategory =
  | 'travel'
  | 'airline'
  | 'lodging'
  | 'transport'
  | 'dining'
  | 'groceries'
  | 'shopping'
  | 'entertainment'
  | 'wellness'
  | 'membership'
  | 'business'
  | 'other';

/** `'1'` to `'12'`: JSON object keys are strings. */
export type MonthNumber = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '11' | '12';

/** Where a fact was read, and when. */
export interface Source {
  url: string;
  checkedOn: IsoDate;
}

/**
 * One version of a recurring credit. A change to the value, frequency or terms is a new entry with the same `id` and
 * a later `effectiveFrom`; the old one gets an `effectiveTo`, and past claims keep reading it. Versions of one id
 * never overlap (`pnpm test:catalog` checks that).
 */
export interface BenefitDefinition {
  id: BenefitId;
  name: string;
  category: BenefitCategory;
  frequency: Frequency;
  /** Only with `multi_year`: how many years after the last claim it is available again. */
  everyYears?: number;
  /** Face value of one period. `null` for a benefit with no dollar value: it is claimed or not. */
  valueCents: Cents | null;
  /** Only with `monthly`: months whose value differs from `valueCents`. */
  monthlyValueCents?: Partial<Record<MonthNumber, Cents>>;
  /** First day this version applies. Absent: since before this app's records. */
  effectiveFrom?: IsoDate;
  /** Last day this version applies, inclusive. */
  effectiveTo?: IsoDate;
  /** Each eligible person has their own. */
  perCardholder?: boolean;
  /** Locked until this much is spent on the card in the named year. */
  unlock?: { spendCents: Cents; period: 'calendar_year' | 'cardmember_year' };
  /** What to do before or while using it, in one or two sentences. */
  howTo?: string;
  enrollment?: EnrollmentInfo;
  /** Where the credit applies, for matching a purchase: merchants by name, and spending categories. */
  merchants?: string[];
  spendCategoryIds?: CategoryId[];
  /** When it differs from the card's own sources. */
  source?: Source;
}

export interface EnrollmentInfo {
  required: boolean;
  url?: string;
  instructions?: string;
}

export type CapPeriod = 'monthly' | 'quarterly' | 'semi_annual' | 'annual' | 'cardmember_year';

/** A rate falls back to `thenMultiplier` once `spendCents` is spent in the period. */
export interface SpendCap {
  spendCents: Cents;
  period: CapPeriod;
  thenMultiplier: number;
}

/** The category of the rate that applies to everything else. Every card has exactly one. */
export const BASE_CATEGORY: CategoryId = 'everything-else';

/** An earning rate that applies now or will. There is no history: an old rate has no use. */
export interface EarningRate {
  /** Unique within the card, rotating schedule included: cap state is stored under it. */
  id: string;
  /** Categories that earn it. One cap covers all of them together. */
  categoryIds: CategoryId[];
  multiplier: number;
  currencyId: CurrencyId;
  /** The rate applies only when buying this way: through the issuer's portal, or direct from the merchant. */
  channel?: 'portal' | 'direct';
  /** The rate applies at these merchants alone, not in all of `categoryIds`. */
  merchants?: string[];
  /** First and last day it applies, both inclusive, for a promotion or an announced change. */
  effectiveFrom?: IsoDate;
  effectiveTo?: IsoDate;
  cap?: SpendCap;
  /** The cardholder picks which of `categoryIds` earn it, or the issuer picks the top one. */
  choice?: { slots: number; pickedBy: 'member' | 'issuer' };
  /** A limit or exception that the other fields can't say. */
  note?: string;
}

/** Bonus categories that change every quarter. */
export interface RotatingSchedule {
  /** Shares the id space of `EarningRate.id`. */
  id: string;
  multiplier: number;
  currencyId: CurrencyId;
  activationRequired: boolean;
  activationUrl?: string;
  cap?: SpendCap;
  /** Keyed by quarter, `YYYY-Q#`. A quarter that isn't announced is absent. */
  quarters: Record<PeriodKey, { categoryIds: CategoryId[]; label: string; merchants?: string[] }>;
}

/** What one card adds to a shared protection rule: its own limits and terms. */
export interface CardProtection {
  /** A file name under `catalog/protections/`, without `.json`. */
  ruleId: string;
  /** What is covered and when, in this repository's own words. */
  terms: string;
  limitCents?: Cents;
  /** Car rental cover: whether it pays before the renter's own insurance. */
  primary?: boolean;
  claimInfo?: string;
  source?: Source;
}

/** A loyalty status that comes with the card. */
export interface CardLoyalty {
  /** A file name under `catalog/loyalty/`, without `.json`. */
  programId: string;
  tier: string;
  enrollment?: EnrollmentInfo;
  note?: string;
  source?: Source;
}

/** Anything else worth looking up: lounges, hotel programmes, fee waivers. */
export interface CardPerk {
  /** Unique within the card. */
  id: string;
  kind: 'lounge' | 'travel' | 'lodging' | 'dining' | 'shopping' | 'entertainment' | 'other';
  name: string;
  summary: string;
  enrollment?: EnrollmentInfo;
  /** Each eligible person has their own. */
  perCardholder?: boolean;
  source?: Source;
}

/** When the issuer withholds a sign-up bonus. */
export interface BonusEligibility {
  /** Months that must pass since the last bonus on the same product or family. */
  cooldownMonths?: number;
  oncePerLifetime?: boolean;
  /** Cards that share the cooldown, this one excluded. */
  familyTemplateIds?: CardTemplateId[];
  /** The issuer counts recently opened cards of any bank (5/24). */
  subjectTo524?: boolean;
  note?: string;
}

export type CardNetwork = 'amex' | 'visa' | 'mastercard' | 'discover';

/** One file under `catalog/cards/<issuer>/`. */
export interface CardTemplate {
  id: CardTemplateId;
  name: string;
  /** The folder name, such as `amex`. */
  issuerId: string;
  issuerName: string;
  network: CardNetwork;
  isBusiness: boolean;
  countsToward524: boolean;
  annualFeeCents: Cents;
  /** Fee for one more authorized user. Absent: unknown or free. */
  authorizedUserFeeCents?: Cents;
  foreignTransactionFeePercent: number;
  earningRates: EarningRate[];
  rotating?: RotatingSchedule;
  benefits: BenefitDefinition[];
  protections: CardProtection[];
  loyalty: CardLoyalty[];
  perks: CardPerk[];
  bonusEligibility?: BonusEligibility;
  /** The issuer's own pages, each with the day it was read. At least one. */
  sources: Source[];
}

/** One file under `catalog/protections/`: the rule itself, without any card's limits. */
export interface ProtectionRule {
  id: string;
  name: string;
  summary: string;
  /** Words a member would use for it, for plain search. */
  keywords: string[];
}

/** One file under `catalog/loyalty/`. */
export interface LoyaltyProgram {
  id: string;
  name: string;
  kind: 'hotel' | 'airline' | 'car_rental' | 'other';
  url: string;
}

/** One file under `catalog/currencies/`. */
export interface RewardCurrency {
  id: CurrencyId;
  name: string;
  shortName: string;
  kind: 'points' | 'miles' | 'cash';
}

/** One file under `catalog/categories/`. */
export interface SpendCategory {
  id: CategoryId;
  name: string;
  /** Position among the chips. */
  order: number;
  /** A broader category whose rates also apply, such as `travel` for `flights`. */
  parentId?: CategoryId;
  /** Words and merchants the offline matcher looks for, lower case. */
  keywords: string[];
}

/** The whole catalog, each kind keyed by id. */
export interface Catalog {
  cards: Readonly<Record<CardTemplateId, CardTemplate>>;
  protections: Readonly<Record<string, ProtectionRule>>;
  loyalty: Readonly<Record<string, LoyaltyProgram>>;
  currencies: Readonly<Record<CurrencyId, RewardCurrency>>;
  categories: Readonly<Record<CategoryId, SpendCategory>>;
}
