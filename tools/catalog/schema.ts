// The shape of each kind of catalog file. Build time only: the app never imports this. The checks at the bottom
// stop compiling when a schema and its domain type drift apart.
import { z } from 'zod';
import type { CatalogKind } from '../../src/shared/catalog/files.ts';
import type {
  CardTemplate,
  LoyaltyProgram,
  ProtectionRule,
  RewardCurrency,
  SpendCategory,
} from '../../src/shared/domain/index.ts';

const optional = z.exactOptional;
const text = z.string().min(1);
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const templateId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const httpsUrl = z.string().regex(/^https:\/\/\S+$/);
const cents = z.int().min(0);
const multiplier = z.number().min(0);
const count = z.int().min(1);

const source = z.strictObject({ url: httpsUrl, checkedOn: day });

const enrollment = z.strictObject({
  required: z.boolean(),
  url: optional(httpsUrl),
  instructions: optional(text),
});

const capPeriod = z.enum(['monthly', 'quarterly', 'semi_annual', 'annual', 'cardmember_year']);
const cap = z.strictObject({ spendCents: cents, period: capPeriod, thenMultiplier: multiplier });

const month = z.enum(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);

const benefit = z.strictObject({
  id: slug,
  name: text,
  category: z.enum([
    'travel',
    'airline',
    'lodging',
    'transport',
    'dining',
    'groceries',
    'shopping',
    'entertainment',
    'wellness',
    'membership',
    'business',
    'other',
  ]),
  frequency: z.enum([...capPeriod.options, 'multi_year', 'one_time']),
  everyYears: optional(count),
  valueCents: cents.nullable(),
  monthlyValueCents: optional(z.partialRecord(month, cents)),
  effectiveFrom: optional(day),
  effectiveTo: optional(day),
  perCardholder: optional(z.boolean()),
  unlock: optional(
    z.strictObject({ spendCents: cents, period: z.enum(['calendar_year', 'cardmember_year']) }),
  ),
  howTo: optional(text),
  enrollment: optional(enrollment),
  merchants: optional(z.array(text)),
  spendCategoryIds: optional(z.array(slug)),
  source: optional(source),
});

const earningRate = z.strictObject({
  id: slug,
  categoryIds: z.array(slug).min(1),
  multiplier,
  currencyId: slug,
  channel: optional(z.enum(['portal', 'direct'])),
  merchants: optional(z.array(text).min(1)),
  effectiveFrom: optional(day),
  effectiveTo: optional(day),
  cap: optional(cap),
  choice: optional(z.strictObject({ slots: count, pickedBy: z.enum(['member', 'issuer']) })),
  note: optional(text),
});

const rotating = z.strictObject({
  id: slug,
  multiplier,
  currencyId: slug,
  activationRequired: z.boolean(),
  activationUrl: optional(httpsUrl),
  cap: optional(cap),
  quarters: z.record(
    z.string().regex(/^\d{4}-Q[1-4]$/),
    z.strictObject({
      categoryIds: z.array(slug).min(1),
      label: text,
      merchants: optional(z.array(text)),
    }),
  ),
});

const card = z.strictObject({
  id: templateId,
  name: text,
  issuerId: slug,
  issuerName: text,
  network: z.enum(['amex', 'visa', 'mastercard', 'discover']),
  isBusiness: z.boolean(),
  countsToward524: z.boolean(),
  annualFeeCents: cents,
  authorizedUserFeeCents: optional(cents),
  foreignTransactionFeePercent: z.number().min(0),
  earningRates: z.array(earningRate).min(1),
  rotating: optional(rotating),
  benefits: z.array(benefit),
  protections: z.array(
    z.strictObject({
      ruleId: slug,
      terms: text,
      limitCents: optional(cents),
      primary: optional(z.boolean()),
      claimInfo: optional(text),
      source: optional(source),
    }),
  ),
  loyalty: z.array(
    z.strictObject({
      programId: slug,
      tier: text,
      enrollment: optional(enrollment),
      note: optional(text),
      source: optional(source),
    }),
  ),
  perks: z.array(
    z.strictObject({
      id: slug,
      kind: z.enum(['lounge', 'travel', 'lodging', 'dining', 'shopping', 'entertainment', 'other']),
      name: text,
      summary: text,
      enrollment: optional(enrollment),
      perCardholder: optional(z.boolean()),
      source: optional(source),
    }),
  ),
  bonusEligibility: optional(
    z.strictObject({
      cooldownMonths: optional(count),
      oncePerLifetime: optional(z.boolean()),
      familyTemplateIds: optional(z.array(templateId)),
      subjectTo524: optional(z.boolean()),
      note: optional(text),
    }),
  ),
  sources: z.array(source).min(1),
});

const protection = z.strictObject({
  id: slug,
  name: text,
  summary: text,
  keywords: z.array(text).min(1),
});

const loyalty = z.strictObject({
  id: slug,
  name: text,
  kind: z.enum(['hotel', 'airline', 'car_rental', 'other']),
  url: httpsUrl,
});

const currency = z.strictObject({
  id: slug,
  name: text,
  shortName: text,
  kind: z.enum(['points', 'miles', 'cash']),
});

const category = z.strictObject({
  id: slug,
  name: text,
  order: z.int().min(0),
  parentId: optional(slug),
  keywords: z.array(text),
});

/** A file may point its editor at its JSON schema; the catalog drops that key. */
const $schema = { $schema: optional(z.string()) };

/** The schema of one file of each kind, and the name of its JSON schema under `catalog/schema/`. */
export const FILE_SCHEMAS = {
  cards: { name: 'card', schema: card.extend($schema) },
  protections: { name: 'protection', schema: protection.extend($schema) },
  loyalty: { name: 'loyalty', schema: loyalty.extend($schema) },
  currencies: { name: 'currency', schema: currency.extend($schema) },
  categories: { name: 'category', schema: category.extend($schema) },
} satisfies Record<CatalogKind, { name: string; schema: z.ZodType }>;

// Mutual assignability alone misses an optional key that only one side has, so compare with every key required.
type Every<T> = T extends readonly (infer E)[]
  ? Every<E>[]
  : T extends object
    ? { [K in keyof T]-?: Every<T[K]> }
    : T;
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Same<A, B> = Mutual<A, B> extends true ? Mutual<Every<A>, Every<B>> : false;
type Holds<T extends true> = T;

export type SchemasMatchTheDomain = [
  Holds<Same<z.output<typeof card>, CardTemplate>>,
  Holds<Same<z.output<typeof protection>, ProtectionRule>>,
  Holds<Same<z.output<typeof loyalty>, LoyaltyProgram>>,
  Holds<Same<z.output<typeof currency>, RewardCurrency>>,
  Holds<Same<z.output<typeof category>, SpendCategory>>,
];
