// A made-up catalog and household for the which-card tests. "Today" is `TODAY` of the shared fixture.
import type {
  BenefitDefinition,
  CardInstance,
  CardTemplate,
  Catalog,
  ClaimEvent,
  HouseholdData,
  SpendCategory,
  TargetedOffer,
} from '../../src/shared/domain/index.ts';
import { foldLedger } from '../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../src/shared/ledger/states.ts';
import type { PurchaseQuery, WhichCardContext } from '../../src/which-card/types.ts';
import { emptyHousehold, JAMIE, ROBIN, TODAY } from '../data/fixture.ts';

export { JAMIE, ROBIN, TODAY };

const category = (
  id: string,
  name: string,
  order: number,
  keywords: string[],
  parentId?: string,
): SpendCategory => ({ id, name, order, keywords, ...(parentId ? { parentId } : {}) });

const byId = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

export const categories = byId([
  category('dining', 'Dining', 10, ['restaurant', 'coffee', 'food delivery', "mcdonald's"]),
  category('groceries', 'Groceries', 20, ['grocery', 'supermarket']),
  category('online-groceries', 'Online groceries', 30, ['grocery delivery'], 'groceries'),
  category('travel', 'Travel', 60, ['trip']),
  category('flights', 'Flights', 70, ['flight', 'airline', 'plane ticket'], 'travel'),
  category('hotels', 'Hotels', 80, ['hotel', 'motel'], 'travel'),
  category('rideshare', 'Rideshare', 130, ['ride', 'taxi', 'uber', 'lyft']),
  category('movies', 'Movies', 200, ['movie', 'cinema']),
  category('live-entertainment', 'Live entertainment', 210, ['concert', 'ticket']),
  category('everything-else', 'Everything else', 290, []),
]);

const template = (id: string, name: string, over: Partial<CardTemplate> = {}): CardTemplate => ({
  id,
  name,
  issuerId: 'example',
  issuerName: 'Example Bank',
  network: 'visa',
  isBusiness: false,
  countsToward524: false,
  annualFeeCents: 0,
  foreignTransactionFeePercent: 0,
  earningRates: [
    { id: 'base', categoryIds: ['everything-else'], multiplier: 1, currencyId: 'points' },
  ],
  benefits: [],
  protections: [],
  loyalty: [],
  perks: [],
  sources: [{ url: 'https://bank.example.com/', checkedOn: '2030-01-01' }],
  ...over,
});

const rate = (
  id: string,
  categoryId: string,
  multiplier: number,
  over: Partial<CardTemplate['earningRates'][number]> = {},
): CardTemplate['earningRates'][number] => ({
  id,
  categoryIds: [categoryId],
  multiplier,
  currencyId: 'points',
  ...over,
});

export const benefit = (id: string, over: Partial<BenefitDefinition> = {}): BenefitDefinition => ({
  id,
  name: id,
  category: 'other',
  frequency: 'monthly',
  valueCents: 2_500,
  ...over,
});

export const catalog: Catalog = {
  categories,
  currencies: {
    points: { id: 'points', name: 'Example Points', shortName: 'PTS', kind: 'points' },
    miles: { id: 'miles', name: 'Example Miles', shortName: 'MLS', kind: 'miles' },
    cash: { id: 'cash', name: 'Cash back', shortName: 'Cash', kind: 'cash' },
  },
  protections: {},
  loyalty: {},
  cards: byId([
    template('example/dining', 'Dining Card', {
      earningRates: [rate('base', 'everything-else', 1), rate('dining', 'dining', 3)],
      benefits: [
        benefit('dining-credit', {
          name: 'Dining credit',
          merchants: ['Example Eats', 'Sample Table'],
          spendCategoryIds: ['dining'],
        }),
      ],
      perks: [
        { id: 'lounge', kind: 'lounge', name: 'Sample Airport Club', summary: 'A lounge.' },
        { id: 'pass', kind: 'dining', name: 'Imaginary Delivery Pass', summary: 'A pass.' },
      ],
    }),
    template('example/travel', 'Travel Card', {
      earningRates: [
        rate('base', 'everything-else', 1),
        rate('flights', 'flights', 5, {
          cap: { spendCents: 100_000, period: 'annual', thenMultiplier: 1 },
        }),
        rate('portal', 'travel', 10, { channel: 'portal' }),
        rate('hotels', 'hotels', 4, { channel: 'direct' }),
      ],
      benefits: [
        benefit('hotel-credit', {
          name: 'Hotel credit',
          frequency: 'semi_annual',
          valueCents: 30_000,
          merchants: ['Example Stays'],
          spendCategoryIds: ['hotels'],
        }),
        benefit('airline-credit', {
          name: 'Airline fee credit',
          frequency: 'annual',
          valueCents: 20_000,
          merchants: ['Example Airlines'],
        }),
        benefit('ride-cash', {
          name: 'Ride cash',
          valueCents: 1_500,
          merchants: ['Uber', 'Uber Eats'],
        }),
        benefit('walmart-style', {
          name: 'Shop membership credit',
          valueCents: 1_300,
          merchants: ['Samplemart+'],
        }),
      ],
    }),
    template('example/rotator', 'Rotating Card', {
      earningRates: [
        rate('base', 'everything-else', 1, { currencyId: 'miles' }),
        rate('dining', 'dining', 2, { currencyId: 'miles' }),
      ],
      rotating: {
        id: 'quarterly',
        multiplier: 5,
        currencyId: 'miles',
        activationRequired: true,
        activationUrl: 'https://bank.example.com/activate',
        cap: { spendCents: 150_000, period: 'quarterly', thenMultiplier: 1 },
        quarters: {
          '2030-Q1': {
            categoryIds: ['groceries'],
            label: 'Grocery stores and Sample Charity',
            merchants: ['Sample Charity'],
          },
          '2030-Q2': { categoryIds: ['dining'], label: 'Dining' },
        },
      },
    }),
    template('example/cash', 'Cash Card', {
      earningRates: [
        rate('base', 'everything-else', 2, { currencyId: 'cash' }),
        rate('lyft', 'rideshare', 5, {
          currencyId: 'cash',
          merchants: ['Lyft'],
          effectiveTo: '2030-03-31',
        }),
        rate('pick', 'dining', 3, {
          categoryIds: ['dining', 'movies'],
          currencyId: 'cash',
          choice: { slots: 1, pickedBy: 'member' },
        }),
        rate('later', 'movies', 9, { currencyId: 'cash', effectiveFrom: '2030-04-01' }),
      ],
      benefits: [
        benefit('visit', {
          name: 'Lounge visit',
          frequency: 'annual',
          valueCents: null,
          merchants: ['Imaginary Lounge'],
        }),
        benefit('unlocked', {
          name: 'Companion night',
          frequency: 'annual',
          valueCents: null,
          unlock: { spendCents: 1_000_000, period: 'calendar_year' },
        }),
      ],
    }),
  ]),
};

export const card = (
  id: string,
  templateId: string,
  label: string,
  over: Partial<CardInstance> = {},
): CardInstance => ({
  id,
  templateId,
  label,
  cardholderId: ROBIN,
  carriedBy: [ROBIN],
  isAuthorizedUser: false,
  openDate: '2029-01-10',
  renewalDate: '2030-06-01',
  status: 'open',
  ...over,
});

/** Robin carries the dining and rotating cards, Jamie the travel card, and nobody the cash card. */
export const dining = card('dining', 'example/dining', 'Dining 1');
export const travel = card('travel', 'example/travel', 'Travel 1', {
  cardholderId: JAMIE,
  carriedBy: [JAMIE],
});
export const rotator = card('rotator', 'example/rotator', 'Rotating 1');
export const cash = card('cash', 'example/cash', 'Cash 1', { carriedBy: [] });
export const cards = [dining, travel, rotator, cash];

export const offer = (id: string, over: Partial<TargetedOffer> = {}): TargetedOffer => ({
  id,
  cardInstanceId: 'travel',
  merchant: 'Example Outfitters',
  minSpendCents: 10_000,
  rewardCents: 2_000,
  expiresOn: '2030-04-01',
  status: 'added',
  ...over,
});

interface Over {
  phrase?: string;
  categoryIds?: string[];
  cards?: CardInstance[];
  offers?: TargetedOffer[];
  claims?: ClaimEvent[];
  memberId?: string;
  today?: string;
}

export function context({
  phrase = '',
  categoryIds = [],
  cards: held = cards,
  offers = [],
  claims = [],
  memberId = ROBIN,
  today = TODAY,
}: Over = {}): WhichCardContext {
  const query: PurchaseQuery = { phrase, categoryIds };
  return {
    query,
    today,
    memberId,
    cards: held,
    catalog,
    benefitStates: benefitStates({ cards: held, catalog, ledger: foldLedger(claims), today }),
    offers,
  };
}

/** A household with the four cards, one offer and one saved phrase. */
export const household = (): HouseholdData => ({
  ...emptyHousehold(),
  members: [
    { id: ROBIN, name: 'Robin', order: 0 },
    { id: JAMIE, name: 'Jamie', order: 1 },
  ],
  cards: structuredClone(cards),
  offers: [offer('offer-1')],
  aliases: [
    { id: 'corner bakery', categoryIds: ['dining'], source: 'ai', lastUsedOn: '2030-03-01' },
  ],
});
