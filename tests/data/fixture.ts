// A small made-up household, all in 2030 but for one old claim. Each call returns new objects.
import {
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_PUSH_PREFERENCES,
  type ClaimDraft,
  type ClaimEvent,
  type HouseholdData,
  type PersonalDiningSearch,
} from '../../src/shared/domain/index.ts';

/** The clock's time in the tests, unless a test moves it. */
export const NOW = '2030-03-15T17:00:00.000Z';
export const TODAY = '2030-03-15';

export const ROBIN = 'robin';
export const JAMIE = 'jamie';
/** Has a sign-up bonus and counters. */
export const CARD = 'card-1';
/** Has neither. */
export const PLAIN_CARD = 'card-2';

export const claim = (over: Partial<ClaimEvent> & { eventId: string }): ClaimEvent => ({
  type: 'claim',
  cardInstanceId: CARD,
  benefitId: 'dining-credit',
  periodKey: '2030-03',
  claimedOn: '2030-03-02',
  amountCents: 1_000,
  status: 'claimed',
  updatedBy: ROBIN,
  updatedAt: '2030-03-02T18:00:00.000Z',
  ...over,
});

export const draft = (over: Partial<ClaimDraft> = {}): ClaimDraft => ({
  cardInstanceId: CARD,
  benefitId: 'dining-credit',
  periodKey: '2030-03',
  claimedOn: TODAY,
  amountCents: 2_500,
  status: 'claimed',
  ...over,
});

export const fixtureHousehold = (): HouseholdData => ({
  settings: {
    id: 'household-1',
    name: 'Example household',
    timezone: 'America/New_York',
    feeWaived: false,
    homeArea: 'Springfield',
  },
  members: [
    { id: ROBIN, name: 'Robin', order: 0 },
    { id: JAMIE, name: 'Jamie', order: 1 },
  ],
  cards: [
    {
      id: CARD,
      templateId: 'example/everyday',
      label: 'Example 1',
      cardholderId: ROBIN,
      carriedBy: [ROBIN],
      isAuthorizedUser: false,
      openDate: '2030-01-10',
      renewalDate: '2031-01-10',
      status: 'open',
      signupBonus: {
        targetCents: 400_000,
        spend: { cents: 100_000 },
        deadline: '2030-04-10',
        completed: false,
      },
      spendByPeriod: { '2030': { cents: 100_000 }, CY2030: { cents: 100_000 } },
      activatedQuarters: { '2030-Q1': true },
      notes: 'In the drawer',
    },
    {
      id: PLAIN_CARD,
      templateId: 'example/travel',
      label: 'Example 2',
      cardholderId: JAMIE,
      carriedBy: [JAMIE],
      isAuthorizedUser: false,
      openDate: '2026-06-01',
      renewalDate: '2030-06-01',
      status: 'open',
    },
  ],
  ledger: [
    claim({
      eventId: 'old-claim',
      cardInstanceId: PLAIN_CARD,
      benefitId: 'entry-fee',
      periodKey: 'MY2027-05-03',
      claimedOn: '2027-05-03',
      updatedAt: '2027-05-03T18:00:00.000Z',
    }),
    claim({
      eventId: 'february-claim',
      periodKey: '2030-02',
      claimedOn: '2030-02-10',
      updatedBy: JAMIE,
      updatedAt: '2030-02-10T18:00:00.000Z',
    }),
    claim({ eventId: 'march-claim', notes: 'Lunch' }),
  ],
  vouchers: [
    {
      id: 'voucher-1',
      kind: 'free_night',
      program: 'Example Hotels',
      description: 'One night',
      issuedOn: '2030-01-10',
      expiresOn: '2031-01-10',
      redeemed: false,
      notes: 'Ask for a high floor',
    },
  ],
  offers: [
    {
      id: 'offer-1',
      cardInstanceId: CARD,
      merchant: 'Example Books',
      minSpendCents: 5_000,
      rewardCents: 1_000,
      expiresOn: '2030-05-01',
      status: 'added',
    },
  ],
  diningSpots: [
    {
      id: 'spot-1',
      name: 'Example Bistro',
      city: 'Springfield',
      program: 'resy',
      url: 'https://bistro.example.com/',
      addedBy: JAMIE,
    },
  ],
  enrollments: [
    {
      id: 'enrollment-1',
      memberId: ROBIN,
      cardInstanceId: CARD,
      kind: 'benefit',
      targetId: 'dining-credit',
      state: 'enrolled',
    },
  ],
  aliases: [
    {
      id: 'corner shop',
      categoryIds: ['groceries'],
      source: 'member',
      lastUsedOn: '2030-03-01',
    },
  ],
  preferences: [
    {
      id: JAMIE,
      themeId: 'example-theme',
      calendar: { ...DEFAULT_CALENDAR_PREFERENCES, includeRenewals: true },
      push: DEFAULT_PUSH_PREFERENCES,
    },
  ],
});

/** A household nobody has entered anything in yet. */
export const emptyHousehold = (): HouseholdData => ({
  settings: {
    id: 'household-2',
    name: 'New household',
    timezone: 'America/Chicago',
    feeWaived: false,
  },
  members: [{ id: JAMIE, name: 'Jamie', order: 0 }],
  cards: [],
  ledger: [],
  vouchers: [],
  offers: [],
  diningSpots: [],
  enrollments: [],
  aliases: [],
  preferences: [],
});

export const diningSearch = (id = 'search-1'): PersonalDiningSearch => ({
  id,
  query: { city: 'Springfield', wish: 'quiet' },
  results: [{ name: 'Example Bistro', summary: 'Small and quiet' }],
  attributionHtml: '<p>Example search</p>',
  searchedAt: NOW,
});
