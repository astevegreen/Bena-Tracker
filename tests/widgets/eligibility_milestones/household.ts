// Made-up products and accounts for the eligibility tests.
import type {
  BenefitDefinition,
  BonusEligibility,
  CardInstance,
  CardTemplate,
  Catalog,
} from '../../../src/shared/domain/index.ts';

export const product = (
  id: string,
  over: Partial<CardTemplate> & { rule?: BonusEligibility } = {},
): CardTemplate => {
  const { rule, ...rest } = over;
  return {
    id,
    name: id.split('/')[1] ?? id,
    issuerId: 'example',
    issuerName: 'Example Bank',
    network: 'visa',
    isBusiness: false,
    countsToward524: true,
    annualFeeCents: 9_500,
    foreignTransactionFeePercent: 0,
    earningRates: [
      { id: 'base', categoryIds: ['everything-else'], multiplier: 1, currencyId: 'points' },
    ],
    benefits: [] as BenefitDefinition[],
    protections: [],
    loyalty: [],
    perks: [],
    sources: [{ url: 'https://bank.example.com/', checkedOn: '2030-01-01' }],
    ...(rule ? { bonusEligibility: rule } : {}),
    ...rest,
  };
};

export const catalogOfProducts = (...templates: CardTemplate[]): Catalog => ({
  cards: Object.fromEntries(templates.map((template) => [template.id, template])),
  protections: {},
  loyalty: {},
  currencies: {},
  categories: {},
});

export const account = (id: string, over: Partial<CardInstance> = {}): CardInstance => ({
  id,
  templateId: 'example/personal',
  label: id,
  cardholderId: 'robin',
  carriedBy: ['robin'],
  isAuthorizedUser: false,
  openDate: '2029-01-15',
  renewalDate: '2030-01-15',
  status: 'open',
  ...over,
});
