// One document of each kind as docs/firestore-layout.md describes it: without its id, which is the document's name.
// `full` has every field the domain type has. Adding a field to a type fails the type check here until the sample has
// it, and then the tests until firestore.rules allows it.
import type {
  CardInstance,
  ClaimEvent,
  DiningSpot,
  Enrollment,
  HouseholdSettings,
  Member,
  MemberPreferences,
  PersonalDiningSearch,
  SignupBonus,
  SpendCounter,
  TargetedOffer,
  VoidEvent,
  Voucher,
} from '../../src/shared/domain/index.ts';
import { DEFAULT_LAYOUT } from '../../src/shared/domain/index.ts';

type Stored<T> = Omit<T, 'id' | 'eventId'>;
type Full<T> = Required<Stored<T>>;

const counter: Required<SpendCounter> = {
  cents: 120_000,
  asOf: '2030-03-01',
  setAt: '2030-03-02T09:00:00.000Z',
};
const signupBonus: Required<SignupBonus> = {
  targetCents: 400_000,
  spend: counter,
  deadline: '2030-06-01',
  completed: false,
  reward: 'Example points',
};

const claim: Full<ClaimEvent> = {
  type: 'claim',
  cardInstanceId: 'card-1',
  benefitId: 'dining-credit',
  memberId: 'jamie',
  periodKey: '2030-03',
  claimedOn: '2030-03-02',
  amountCents: 1_000,
  status: 'claimed',
  spend: { cents: 1_250, signupBonus: true, periodKeys: ['2030', 'CY2030'] },
  notes: 'Lunch',
  externalUrl: 'https://bistro.example.com/receipt?id=1',
  updatedBy: 'robin',
  updatedAt: '2030-03-02T18:00:00.000Z',
  originalUpdatedBy: 'jamie',
};
const voided: Full<VoidEvent> = {
  type: 'void',
  voidsEventId: 'claim-1',
  cardInstanceId: 'card-1',
  benefitId: 'dining-credit',
  memberId: 'jamie',
  periodKey: '2030-03',
  claimedOn: '2030-03-02',
  updatedBy: 'robin',
  updatedAt: '2030-03-03T18:00:00.000Z',
  originalUpdatedBy: 'jamie',
};
export const CLAIM = claim;
export const VOID = voided;

const settings: Full<HouseholdSettings> = {
  name: 'Example household',
  timezone: 'America/Argentina/Buenos_Aires',
  feeWaived: false,
  homeArea: 'Springfield',
};
const member: Full<Member> = { name: 'Robin', order: 0 };
const card: Full<CardInstance> = {
  templateId: 'example/everyday',
  label: 'Example 1',
  cardholderId: 'robin',
  carriedBy: ['robin', 'jamie'],
  perCardholderMemberIds: ['robin'],
  isAuthorizedUser: false,
  openDate: '2030-01-10',
  renewalDate: '2031-01-10',
  feeWaived: true,
  status: 'closed',
  closedOn: '2030-12-01',
  previousTemplates: [{ templateId: 'example/starter', until: '2030-02-01' }],
  signupBonus,
  spendByPeriod: { '2030': counter, CY2030: { cents: -5 } },
  activatedQuarters: { '2030-Q1': true, '2030-Q2': false },
  rotatingCategories: { '2030-Q1': ['groceries', 'fuel'] },
  capReached: { groceries: { '2030-Q1': true } },
  chosenCategories: { 'choice-a': ['dining'] },
  notes: 'In the drawer',
};
const voucher: Full<Voucher> = {
  kind: 'travel_credit',
  program: 'Example Air',
  description: 'Flight credit',
  valueCents: 10_000,
  cardInstanceId: 'card-1',
  memberId: 'robin',
  issuedOn: '2030-01-10',
  expiresOn: '2031-01-10',
  redeemed: true,
  redeemedOn: '2030-02-01',
  notes: 'One way',
};
const offer: Full<TargetedOffer> = {
  cardInstanceId: 'card-1',
  merchant: 'Example Books',
  minSpendCents: 5_000,
  rewardCents: 1_000,
  expiresOn: '2030-05-01',
  status: 'redeemed',
  redeemedOn: '2030-04-01',
  categoryIds: ['shopping'],
  notes: 'Online only',
};
const spot: Full<DiningSpot> = {
  name: 'Example Bistro',
  city: 'Springfield',
  program: 'resy',
  cuisine: 'French',
  url: 'https://bistro.example.com/',
  verifiedOn: '2030-02-01',
  addedBy: 'jamie',
  notes: 'Ask for the terrace',
};
const enrollment: Full<Enrollment> = {
  memberId: 'robin',
  cardInstanceId: 'card-1',
  kind: 'loyalty',
  targetId: 'example-hotels',
  state: 'enrolled',
  tier: 'Gold',
  expiresOn: '2031-02-28',
  notes: 'Through the card',
};
const preferences: Full<MemberPreferences> = {
  themeId: 'ledger-light',
  layout: DEFAULT_LAYOUT,
  calendar: {
    includeResets: true,
    includeVouchers: true,
    includeRenewals: false,
    includeSignupDeadlines: false,
  },
  push: { weeklyDigest: true },
};
const search: Full<PersonalDiningSearch> = {
  query: { city: 'Springfield', program: 'resy', wish: 'quiet' },
  results: [{ name: 'Example Bistro', summary: 'Small', url: 'https://bistro.example.com/' }],
  attributionHtml: '<p>Example search</p>',
  searchedAt: '2030-03-15T17:00:00.000Z',
};
const aliases = {
  ai: { 'taco stand': { categoryIds: ['dining'], lastUsedOn: '2030-03-10' } },
  member: { 'corner shop': { categoryIds: ['groceries'], lastUsedOn: '2030-03-01' } },
};

type Data = Record<string, unknown>;
export interface Sample {
  /** The document's path under the household. */
  at: string;
  full: Data;
  /** What may be left out. */
  optional: string[];
  /** For a field, values that must be refused. Every field also refuses null and a timestamp. */
  bad: Record<string, unknown[]>;
  deletable: boolean;
}

const LONG = 'x'.repeat(201);
const TOO_LONG = 'x'.repeat(4_001);
const NOT_A_DAY = ['', '2030-3-2', '2030-13-01', '2030-01-32', '2030-03-02T00:00:00.000Z'];
const NOT_AN_ID = ['', 'a/b', 'a b', 'a.b', 'x'.repeat(101), 7];
const NOT_CENTS = [-1, 1.5, '100', 1_000_000_001];
const NOT_A_LINK = [
  '',
  'javascript:alert(1)',
  'bistro.example.com',
  ' https://a.example.com',
  'https://',
  'https://a.example.com\njavascript:alert(1)',
  `https://a.example.com/${'x'.repeat(2_000)}`,
  'ftp://a.example.com',
];
const MANY_RATES = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`r${i}`, {}]));
const NOT_IDS = ['dining', [''], ['a,b'], ['a', 7], ['a', null], [{ a: 1 }]];
const NOT_BY_PERIOD = [
  { march: true },
  { '2030-Q5': true },
  { '2030-Q1,2030-Q2': true },
  [],
  Object.fromEntries(Array.from({ length: 201 }, (_, i) => [String(2000 + i), true])),
];
const MANY_MEMBERS = Array.from({ length: 21 }, (_, i) => `m${i}`);

/** The household's shared documents, each at a path where it is valid. */
export const SHARED: Record<string, Sample> = {
  settings: {
    at: '',
    full: settings,
    optional: ['homeArea'],
    bad: {
      name: [LONG],
      timezone: ['', 'America/', 'New York', `A/${'x'.repeat(64)}`],
      feeWaived: ['false'],
      homeArea: [LONG],
    },
    deletable: false,
  },
  members: {
    at: '/members/robin',
    full: member,
    optional: [],
    bad: { name: [LONG], order: ['1'] },
    deletable: true,
  },
  cards: {
    at: '/cards/card-1',
    full: card,
    optional: [
      'perCardholderMemberIds',
      'feeWaived',
      'closedOn',
      'previousTemplates',
      'signupBonus',
      'spendByPeriod',
      'activatedQuarters',
      'rotatingCategories',
      'capReached',
      'chosenCategories',
      'notes',
    ],
    bad: {
      templateId: ['', 'example everyday', LONG],
      label: [LONG],
      cardholderId: NOT_AN_ID,
      carriedBy: [...NOT_IDS, MANY_MEMBERS],
      perCardholderMemberIds: [...NOT_IDS, MANY_MEMBERS],
      isAuthorizedUser: ['no'],
      openDate: NOT_A_DAY,
      renewalDate: NOT_A_DAY,
      feeWaived: ['yes'],
      status: ['lost'],
      closedOn: NOT_A_DAY,
      previousTemplates: [{}, Array.from({ length: 21 }, () => ({}))],
      signupBonus: [
        // What an increment builds on a card whose bonus is gone.
        { spend: { cents: 100 } },
        { ...signupBonus, targetCents: -1 },
        { ...signupBonus, deadline: 'soon' },
        { ...signupBonus, completed: 1 },
        { ...signupBonus, reward: LONG },
        { ...signupBonus, other: 1 },
        { ...signupBonus, spend: { cents: 1.5 } },
        { ...signupBonus, spend: { ...counter, asOf: 'May' } },
        { ...signupBonus, spend: { ...counter, setAt: '2030-03-02' } },
        // The day and the moment go together.
        { ...signupBonus, spend: { cents: 1, asOf: '2030-03-02' } },
        { ...signupBonus, spend: { cents: 1, other: 1 } },
      ],
      spendByPeriod: NOT_BY_PERIOD,
      activatedQuarters: [...NOT_BY_PERIOD, { '2030-Q1': 'yes' }],
      rotatingCategories: NOT_BY_PERIOD,
      capReached: [[], MANY_RATES],
      chosenCategories: [[], 'dining', MANY_RATES],
      notes: [TOO_LONG],
    },
    deletable: true,
  },
  vouchers: {
    at: '/vouchers/voucher-1',
    full: voucher,
    optional: ['valueCents', 'cardInstanceId', 'memberId', 'redeemedOn', 'notes'],
    bad: {
      kind: ['cash'],
      program: [LONG],
      description: [TOO_LONG],
      valueCents: NOT_CENTS,
      cardInstanceId: NOT_AN_ID,
      memberId: NOT_AN_ID,
      issuedOn: NOT_A_DAY,
      expiresOn: NOT_A_DAY,
      redeemed: ['no'],
      redeemedOn: NOT_A_DAY,
      notes: [TOO_LONG],
    },
    deletable: true,
  },
  offers: {
    at: '/offers/offer-1',
    full: offer,
    optional: ['redeemedOn', 'categoryIds', 'notes'],
    bad: {
      cardInstanceId: NOT_AN_ID,
      merchant: [LONG],
      minSpendCents: NOT_CENTS,
      rewardCents: NOT_CENTS,
      expiresOn: NOT_A_DAY,
      status: ['expired'],
      redeemedOn: NOT_A_DAY,
      categoryIds: [...NOT_IDS, Array.from({ length: 51 }, (_, i) => `c${i}`)],
      notes: [TOO_LONG],
    },
    deletable: true,
  },
  diningSpots: {
    at: '/diningSpots/spot-1',
    full: spot,
    optional: ['cuisine', 'url', 'verifiedOn', 'notes'],
    bad: {
      name: [LONG],
      city: [LONG],
      program: [LONG],
      cuisine: [LONG],
      url: NOT_A_LINK,
      verifiedOn: NOT_A_DAY,
      addedBy: NOT_AN_ID,
      notes: [TOO_LONG],
    },
    deletable: true,
  },
  enrollments: {
    at: '/enrollments/enrollment-1',
    full: enrollment,
    optional: ['cardInstanceId', 'tier', 'expiresOn', 'notes'],
    bad: {
      memberId: NOT_AN_ID,
      cardInstanceId: NOT_AN_ID,
      kind: ['club'],
      targetId: ['', 'a b', LONG],
      state: ['maybe'],
      tier: [LONG],
      expiresOn: NOT_A_DAY,
      notes: [TOO_LONG],
    },
    deletable: true,
  },
  aliases: {
    at: '/aliases/all',
    full: aliases,
    optional: ['ai', 'member'],
    bad: { ai: ['x'], member: ['x'] },
    deletable: false,
  },
  preferences: {
    at: '/preferences/robin',
    full: preferences,
    optional: ['themeId', 'layout', 'calendar', 'push'],
    bad: {
      themeId: NOT_AN_ID,
      layout: [{}, { tabs: 'x' }, { tabs: [], other: 1 }, { tabs: Array(21).fill({}) }],
      calendar: [
        {},
        { ...preferences.calendar, includeResets: 1 },
        { ...preferences.calendar, x: true },
      ],
      push: [{}, { weeklyDigest: 'yes' }, { weeklyDigest: true, x: true }],
    },
    deletable: false,
  },
};

/** One account's own, at `users/<uid>/diningHistory/<id>`. */
export const SEARCH: Sample = {
  at: 'search-1',
  full: search,
  optional: [],
  bad: {
    query: [
      { program: 'resy' },
      { city: LONG },
      { city: 'Springfield', program: LONG },
      { city: 'Springfield', wish: TOO_LONG },
      { city: 'Springfield', other: 1 },
    ],
    results: [{}, Array(51).fill({})],
    attributionHtml: ['x'.repeat(50_001)],
    searchedAt: ['2030-03-15', '2030-03-15T17:00:00Z'],
  },
  deletable: true,
};

export const LEDGER_BAD: Record<string, unknown[]> = {
  cardInstanceId: NOT_AN_ID,
  benefitId: NOT_AN_ID,
  memberId: NOT_AN_ID,
  periodKey: ['', '2030-3', '2030-13', '2030-Q5', '2030-H3', 'CY30', 'MY2030', 'once', '2030-03 '],
  claimedOn: NOT_A_DAY,
  updatedAt: ['', '2030-03-02', '2030-03-02T18:00:00Z', '2030-03-02T18:00:00.000+02:00'],
  originalUpdatedBy: NOT_AN_ID,
  amountCents: NOT_CENTS,
  status: ['', 'lost'],
  notes: [TOO_LONG],
  externalUrl: NOT_A_LINK,
  spend: [
    {},
    { ...claim.spend, cents: -1 },
    { ...claim.spend, signupBonus: 1 },
    { ...claim.spend, periodKeys: ['march'] },
    { ...claim.spend, periodKeys: [2030] },
    { ...claim.spend, periodKeys: Array(11).fill('2030') },
    { ...claim.spend, other: 1 },
  ],
};
