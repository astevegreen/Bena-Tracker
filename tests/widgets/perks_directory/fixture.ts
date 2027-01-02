// A made-up catalog and household with a perk on two cards, loyalty status, sign-ups and protection rules.
import type {
  CardInstance,
  CardTemplate,
  Catalog,
  HouseholdData,
  ProtectionRule,
} from '../../../src/shared/domain/index.ts';
import { emptyHousehold } from '../../data/fixture.ts';

export const ROBIN = 'robin';
export const JAMIE = 'jamie';

const template = (id: string, name: string, over: Partial<CardTemplate>): CardTemplate => ({
  id,
  name,
  issuerId: 'example',
  issuerName: 'Example Bank',
  network: 'visa',
  isBusiness: false,
  countsToward524: false,
  annualFeeCents: 0,
  foreignTransactionFeePercent: 0,
  earningRates: [],
  benefits: [],
  protections: [],
  loyalty: [],
  perks: [],
  sources: [{ url: 'https://bank.example.com/', checkedOn: '2030-01-01' }],
  ...over,
});

const rule = (id: string, name: string, summary: string, keywords: string[]): ProtectionRule => ({
  id,
  name,
  summary,
  keywords,
});

export const RULES = {
  'trip-delay': rule('trip-delay', 'Trip delay', 'Extra costs when a trip is held up.', [
    'delayed flight',
    'missed connection',
  ]),
  'cell-phone': rule('cell-phone', 'Cell phone protection', 'Repairs a damaged or stolen phone.', [
    'broken phone',
    'cracked screen',
  ]),
};

export const catalog: Catalog = {
  cards: {
    'example/summit': template('example/summit', 'Summit Reserve', {
      perks: [
        {
          id: 'lounge-pass',
          kind: 'lounge',
          name: 'Lounge pass',
          summary: 'Airport lounge entry.',
          perCardholder: true,
          enrollment: {
            required: true,
            instructions: 'Ask for the pass in your account.',
            url: 'https://bank.example.com/lounge',
          },
        },
        { id: 'early-tables', kind: 'dining', name: 'Early tables', summary: 'Book early.' },
      ],
      benefits: [
        {
          id: 'stream-credit',
          name: 'Streaming credit',
          category: 'entertainment',
          frequency: 'monthly',
          valueCents: 1_000,
          enrollment: { required: true },
        },
      ],
      loyalty: [
        {
          programId: 'pretend-hotels',
          tier: 'Gold',
          enrollment: { required: true, instructions: 'Link your account.' },
        },
      ],
      protections: [
        {
          ruleId: 'trip-delay',
          terms: 'Delays over 6 hours, on trips paid with the card.',
          limitCents: 50_000,
          primary: false,
          claimInfo: 'Call the number on the card.',
          source: { url: 'https://bank.example.com/delay', checkedOn: '2030-01-01' },
        },
        { ruleId: 'cell-phone', terms: 'When the phone bill is paid with the card.' },
      ],
    }),
    'example/daily': template('example/daily', 'Daily', {
      perks: [
        {
          id: 'lounge-pass',
          kind: 'lounge',
          name: 'Lounge pass for a year',
          summary: 'Four visits a year.',
        },
      ],
      loyalty: [{ programId: 'pretend-hotels', tier: 'Silver' }],
    }),
  },
  protections: RULES,
  loyalty: {
    'pretend-hotels': {
      id: 'pretend-hotels',
      name: 'Pretend Hotels',
      kind: 'hotel',
      url: 'https://hotels.example.com/',
    },
    'sample-air': {
      id: 'sample-air',
      name: 'Sample Air',
      kind: 'airline',
      url: 'https://air.example.com/',
    },
  },
  currencies: {},
  categories: {},
};

export const card = (id: string, over: Partial<CardInstance> = {}): CardInstance => ({
  id,
  templateId: 'example/summit',
  label: 'Card A',
  cardholderId: ROBIN,
  carriedBy: [ROBIN],
  isAuthorizedUser: false,
  openDate: '2029-01-01',
  renewalDate: '2031-01-01',
  status: 'open',
  ...over,
});

export function household(): HouseholdData {
  return {
    ...emptyHousehold(),
    members: [
      { id: ROBIN, name: 'Robin', order: 0 },
      { id: JAMIE, name: 'Jamie', order: 1 },
    ],
    cards: [
      card('card-a', { perCardholderMemberIds: [ROBIN, JAMIE] }),
      card('card-b', { templateId: 'example/daily', label: 'Card B', cardholderId: JAMIE }),
    ],
  };
}
