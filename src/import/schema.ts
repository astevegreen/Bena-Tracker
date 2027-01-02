// What each record in a backup file may hold. A file is untrusted, so nothing passes that the database would
// refuse: the limits are those of `firestore.rules` (docs/firestore-layout.md), and an unknown field is an error.
// Dropping it silently would lose what someone typed, and the database refuses it anyway.
//
// The checks at the bottom stop compiling when a schema and its domain type drift apart.
import { z } from 'zod';
import type {
  CardInstance,
  DiningSpot,
  Enrollment,
  HouseholdSettings,
  LearnedAlias,
  LedgerEvent,
  Member,
  MemberPreferences,
  TargetedOffer,
  Voucher,
} from '../shared/domain/index.ts';
import { MAX_ALIASES } from '../shared/domain/index.ts';
import { isIsoDate } from '../shared/periods/dates.ts';

const optional = z.exactOptional;

/** Words that finish a sentence that starts with the field's name. */
const needs = (what: string) => ({
  error: (issue: { input?: unknown }) => (issue.input === undefined ? 'is missing' : what),
});

/** Counted in characters, as the database does, so an emoji counts once. */
const fits = (max: number) => (value: string) => value.length <= max || [...value].length <= max;

const text = (max: number) =>
  z
    .string(needs('needs to be text'))
    .refine(fits(max), { error: `is longer than ${max} characters` });

const label = text(200);
const notes = text(4_000);

const matching = (pattern: RegExp, what: string) =>
  z.string(needs(what)).regex(pattern, { error: what });

/** The database keeps names like `__this__` for itself, and refuses them whatever its rules say. */
const unreserved = (name: string) => !/^__.*__$/s.test(name);
const RESERVED = 'can’t both start and end with "__"';

const ID = 'needs an id: up to 100 letters, digits, "-" or "_"';
const id = matching(/^[A-Za-z0-9_-]{1,100}$/, ID).refine(unreserved, { error: RESERVED });
/** A void's id is its claim's with `void-` in front. */
const voidId = matching(/^[A-Za-z0-9_-]{1,105}$/, ID);
const catalogId = matching(/^[A-Za-z0-9_/-]{1,200}$/, 'needs a catalog id, such as "issuer/card"');

// Periods run years past a date, so one near the last year that can be written would break the sums on it.
const FIRST_YEAR_TOO_FAR = '9000';
const isDay = (value: string) => isIsoDate(value) && value < FIRST_YEAR_TOO_FAR;

const day = z
  .string(needs('needs a date like 2030-03-02'))
  .refine(isDay, { error: 'needs a date like 2030-03-02, and one that exists' });

const instant = z
  .string(needs('needs a time like 2030-03-02T18:00:00.000Z'))
  .refine(isInstant, { error: 'needs a time like 2030-03-02T18:00:00.000Z' });

function isInstant(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

const PERIOD = 'needs a period, such as 2030-03, 2030-Q1 or CY2030';
// The database takes any digits after `MY`; a day that doesn't exist would break every screen that names it.
const period = matching(
  /^(?:(?:CY)?\d{4}|\d{4}-(?:0[1-9]|1[0-2]|Q[1-4]|H[12])|MY\d{4}-\d{2}-\d{2}|ONCE)$/,
  PERIOD,
).refine(
  (key) =>
    key.startsWith('MY')
      ? isDay(key.slice(2))
      : key === 'ONCE' || key.replace('CY', '') < FIRST_YEAR_TOO_FAR,
  { error: PERIOD },
);

const url = z
  .string(needs('needs a web address'))
  .max(2_000, { error: 'is longer than 2000 characters' })
  // One line, and never `javascript:`: it is shown as a link.
  .regex(/^https?:\/\/[^\n\r\u2028\u2029]+$/i, {
    error: 'needs a web address that starts with http:// or https://',
  });

const AMOUNT = 'needs a whole number of cents, from 0 to 1000000000';
const cents = z.int(needs(AMOUNT)).min(0, { error: AMOUNT }).max(1_000_000_000, { error: AMOUNT });

const flag = z.boolean(needs('needs true or false'));

const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, needs(`needs to be one of: ${values.join(', ')}`));

const list = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item, needs('needs to be a list')).max(max, { error: `has more than ${max} entries` });

const ids = (max: number) => list(id, max);

const map = <K extends z.core.$ZodRecordKey, V extends z.ZodType>(key: K, value: V, max: number) =>
  z
    .record(key, value, needs('needs to be a set of named values'))
    .refine((entries) => Object.keys(entries).length <= max, {
      error: `has more than ${max} entries`,
    });

const object = <T extends z.core.$ZodShape>(shape: T) =>
  z.strictObject(shape, {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `has a field this app doesn't know: ${issue.keys
            .slice(0, 3)
            .map((key) => `"${key.slice(0, 40)}"`)
            .join(', ')}`
        : issue.input === undefined
          ? 'is missing'
          : 'needs to be a record with named fields',
  });

// The household

const timezone = text(64)
  .regex(/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/, {
    error: 'needs a time zone name, such as America/New_York',
  })
  .refine(isKnownZone, { error: "names a time zone this device doesn't know" });

function isKnownZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const settingsShape = {
  id,
  name: label,
  timezone,
  feeWaived: flag,
  homeArea: optional(label),
};
export const settings = object(settingsShape);
/** In a partial file: only the settings it wants to change. */
export const partialSettings = object({
  id: optional(id),
  name: optional(label),
  timezone: optional(timezone),
  feeWaived: optional(flag),
  homeArea: optional(label),
});

export const member = object({
  id,
  name: label,
  order: z.number(needs('needs a number')),
});

// Cards

const COUNT = 'needs a whole number of cents';
const counter = object({
  cents: z.int(needs(COUNT)),
  asOf: optional(day),
  setAt: optional(instant),
}).refine((value) => (value.asOf === undefined) === (value.setAt === undefined), {
  error: 'needs "asOf" and "setAt" together, or neither',
});

const signupBonus = object({
  targetCents: cents,
  spend: counter,
  deadline: day,
  completed: flag,
  reward: optional(label),
});

/** A rate's id in the catalog. */
const rateId = text(200).min(1, { error: 'needs a name' }).refine(unreserved, { error: RESERVED });

export const card = object({
  id,
  templateId: catalogId,
  label,
  cardholderId: id,
  carriedBy: ids(20),
  perCardholderMemberIds: optional(ids(20)),
  isAuthorizedUser: flag,
  openDate: day,
  renewalDate: day,
  feeWaived: optional(flag),
  status: oneOf(['open', 'closed']),
  closedOn: optional(day),
  previousTemplates: optional(list(object({ templateId: catalogId, until: day }), 20)),
  signupBonus: optional(signupBonus),
  spendByPeriod: optional(map(period, counter, 200)),
  activatedQuarters: optional(map(period, flag, 200)),
  rotatingCategories: optional(map(period, ids(50), 200)),
  capReached: optional(map(rateId, map(period, flag, 200), 100)),
  chosenCategories: optional(map(rateId, ids(50), 100)),
  notes: optional(notes),
});

// The ledger

const target = {
  cardInstanceId: id,
  benefitId: id,
  memberId: optional(id),
  periodKey: period,
  claimedOn: day,
  updatedBy: id,
  updatedAt: instant,
  originalUpdatedBy: optional(id),
};

const claim = object({
  type: z.literal('claim'),
  eventId: id,
  ...target,
  amountCents: cents,
  status: oneOf(['claimed', 'pending']),
  spend: optional(object({ cents, signupBonus: flag, periodKeys: list(period, 10) })),
  notes: optional(notes),
  externalUrl: optional(url),
});

const voided = object({
  type: z.literal('void'),
  eventId: voidId,
  ...target,
  voidsEventId: id,
});

export const event = z.discriminatedUnion('type', [claim, voided], {
  error: () => 'needs "type" to be "claim" or "void"',
});

// Everything else

export const voucher = object({
  id,
  kind: oneOf(['free_night', 'companion', 'travel_credit', 'other']),
  program: label,
  description: notes,
  valueCents: optional(cents),
  cardInstanceId: optional(id),
  memberId: optional(id),
  issuedOn: day,
  expiresOn: day,
  redeemed: flag,
  redeemedOn: optional(day),
  notes: optional(notes),
});

export const offer = object({
  id,
  cardInstanceId: id,
  merchant: label,
  minSpendCents: cents,
  rewardCents: cents,
  expiresOn: day,
  status: oneOf(['added', 'redeemed']),
  redeemedOn: optional(day),
  categoryIds: optional(ids(50)),
  notes: optional(notes),
});

export const diningSpot = object({
  id,
  name: label,
  city: label,
  program: label,
  cuisine: optional(label),
  url: optional(url),
  verifiedOn: optional(day),
  addedBy: id,
  notes: optional(notes),
});

export const enrollment = object({
  id,
  memberId: id,
  cardInstanceId: optional(id),
  kind: oneOf(['loyalty', 'perk', 'benefit']),
  targetId: catalogId,
  state: oneOf(['enrolled', 'needs_enrollment']),
  tier: optional(label),
  expiresOn: optional(day),
  notes: optional(notes),
});

export const alias = object({
  // The phrase itself.
  id: text(120).min(1, { error: 'needs the phrase' }).refine(unreserved, { error: RESERVED }),
  categoryIds: ids(50),
  source: oneOf(['ai', 'member']),
  lastUsedOn: day,
});

const layout = object({
  tabs: list(
    object({
      id: label,
      label,
      widgets: list(object({ id: label, hidden: optional(flag) }), 100),
    }),
    20,
  ),
});

const calendar = object({
  includeResets: flag,
  includeVouchers: flag,
  includeRenewals: flag,
  includeSignupDeadlines: flag,
});

/** Storage may leave `calendar` and `push` out; whoever reads fills them in. */
export const preference = object({
  id,
  themeId: optional(id),
  layout: optional(layout),
  calendar: optional(calendar),
  push: optional(object({ weeklyDigest: flag })),
});

// The file

const collections = {
  members: list(member, 50),
  cards: list(card, 500),
  ledger: list(event, 100_000),
  vouchers: list(voucher, 10_000),
  offers: list(offer, 10_000),
  diningSpots: list(diningSpot, 10_000),
  enrollments: list(enrollment, 10_000),
  aliases: list(alias, MAX_ALIASES),
  preferences: list(preference, 50),
};

/** Every part must be there. */
export const fullData = object({ settings, ...collections });

/** A file that says `"partial": true`: any part may be left out, and what is there is checked the same. */
export const partialData = object({
  settings: optional(partialSettings),
  members: optional(collections.members),
  cards: optional(collections.cards),
  ledger: optional(collections.ledger),
  vouchers: optional(collections.vouchers),
  offers: optional(collections.offers),
  diningSpots: optional(collections.diningSpots),
  enrollments: optional(collections.enrollments),
  aliases: optional(collections.aliases),
  preferences: optional(collections.preferences),
});

export const envelope = object({
  schemaVersion: z.int(needs('needs a whole number')),
  exportedAt: instant,
  partial: optional(z.boolean(needs('needs true or false'))),
  data: z.record(z.string(), z.unknown(), needs('needs to be a record with named fields')),
});

// Mutual assignability alone misses an optional key that only one side has, so compare with every key required.
type Every<T> = T extends readonly (infer E)[]
  ? Every<E>[]
  : T extends object
    ? { [K in keyof T]-?: Every<T[K]> }
    : T;
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Same<A, B> = Mutual<A, B> extends true ? Mutual<Every<A>, Every<B>> : false;
type Holds<T extends true> = T;

type StoredPreferences = Omit<MemberPreferences, 'calendar' | 'push'> &
  Partial<Pick<MemberPreferences, 'calendar' | 'push'>>;

export type SchemasMatchTheDomain = [
  Holds<Same<z.output<typeof settings>, HouseholdSettings>>,
  Holds<Same<z.output<typeof member>, Member>>,
  Holds<Same<z.output<typeof card>, CardInstance>>,
  Holds<Same<z.output<typeof event>, LedgerEvent>>,
  Holds<Same<z.output<typeof voucher>, Voucher>>,
  Holds<Same<z.output<typeof offer>, TargetedOffer>>,
  Holds<Same<z.output<typeof diningSpot>, DiningSpot>>,
  Holds<Same<z.output<typeof enrollment>, Enrollment>>,
  Holds<Same<z.output<typeof alias>, LearnedAlias>>,
  Holds<Same<z.output<typeof preference>, StoredPreferences>>,
];
