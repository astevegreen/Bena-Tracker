import { describe, expect, test } from 'vitest';
import type { CardInstance, ClaimEvent, Voucher } from '../../../src/shared/domain/index.ts';
import { foldLedger } from '../../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../../src/shared/ledger/states.ts';
import { summaryTotals, type TotalsInput } from '../../../src/widgets/summary_strip/totals.ts';
import type { CardTemplate } from '../../../src/shared/domain/index.ts';
import { testCatalog } from '../../app/session.tsx';
import {
  claim,
  fixtureHousehold,
  CARD,
  JAMIE,
  PLAIN_CARD,
  ROBIN,
  TODAY,
} from '../../data/fixture.ts';

const base = testCatalog.cards['example/travel'] as CardTemplate;
const catalog = {
  cards: {
    ...testCatalog.cards,
    'example/travel': {
      ...base,
      annualFeeCents: 25_000,
      benefits: [
        {
          id: 'lounge-pass',
          name: 'Per-person credit',
          category: 'travel' as const,
          frequency: 'annual' as const,
          valueCents: 10_000,
          perCardholder: true,
        },
        {
          id: 'locked-credit',
          name: 'Locked credit',
          category: 'travel' as const,
          frequency: 'annual' as const,
          valueCents: 20_000,
          unlock: { spendCents: 1_000_000, period: 'calendar_year' as const },
        },
        {
          id: 'status',
          name: 'No dollar value',
          category: 'travel' as const,
          frequency: 'annual' as const,
          valueCents: null,
        },
      ],
    },
  },
};

const voucher = (id: string, over: Partial<Voucher> = {}): Voucher => ({
  id,
  kind: 'travel_credit',
  program: 'Sample Air',
  description: id,
  issuedOn: '2030-01-01',
  expiresOn: '2030-12-31',
  redeemed: false,
  ...over,
});

function totals(
  over: Partial<TotalsInput> & { ledger?: ClaimEvent[]; cards?: CardInstance[] } = {},
) {
  const household = fixtureHousehold();
  const cards = over.cards ?? household.cards;
  // Robin and Jamie each have their own copy of the per-person credit.
  const shared = cards.map((card) =>
    card.id === PLAIN_CARD ? { ...card, perCardholderMemberIds: [ROBIN, JAMIE] } : card,
  );
  const ledger = foldLedger(over.ledger ?? household.ledger);
  return summaryTotals({
    states: benefitStates({ cards: shared, catalog, ledger, today: TODAY }),
    vouchers: [],
    settings: { feeWaived: false },
    catalog,
    today: TODAY,
    ...over,
    cards: shared,
  });
}

describe('credits', () => {
  test('claimed and available count the current period only', () => {
    // $10 of the $25 month is used; the per-person credit is untouched twice over. February and the locked and
    // valueless credits add nothing.
    expect(totals()).toMatchObject({
      claimedCents: 1_000,
      availableCents: 21_500,
      pendingCents: 0,
    });
  });

  test('a pending claim is in neither claimed nor available', () => {
    const ledger = [claim({ eventId: 'a', status: 'pending', amountCents: 2_000 })];
    expect(totals({ ledger })).toMatchObject({
      claimedCents: 0,
      pendingCents: 2_000,
      availableCents: 20_500,
    });
  });

  test('a person has their own copy of a per-person credit and the shared credits of their cards', () => {
    const ledger = [
      claim({
        eventId: 'p',
        cardInstanceId: PLAIN_CARD,
        benefitId: 'lounge-pass',
        memberId: ROBIN,
        periodKey: '2030',
        amountCents: 4_000,
      }),
    ];
    expect(totals({ ledger, memberId: ROBIN })).toMatchObject({
      claimedCents: 4_000,
      availableCents: 2_500 + 6_000,
    });
    expect(totals({ ledger, memberId: JAMIE })).toMatchObject({
      claimedCents: 0,
      availableCents: 10_000,
    });
  });

  test('a claim on a credit without a dollar value adds nothing', () => {
    const ledger = [
      claim({
        eventId: 's',
        cardInstanceId: PLAIN_CARD,
        benefitId: 'status',
        periodKey: '2030',
        amountCents: 0,
      }),
    ];
    expect(totals({ ledger })).toMatchObject({ claimedCents: 0, availableCents: 22_500 });
  });
});

describe('vouchers', () => {
  const vouchers = [
    voucher('worth', { valueCents: 15_000, memberId: JAMIE }),
    voucher('night', { kind: 'free_night', cardInstanceId: CARD }),
    voucher('household'),
    voucher('last-day', { expiresOn: TODAY }),
    voucher('expired', { valueCents: 9_000, expiresOn: '2030-03-14' }),
    voucher('used', { valueCents: 9_000, redeemed: true }),
  ];

  test('an active one with a value is available, one without is only counted', () => {
    expect(totals({ vouchers })).toMatchObject({
      voucherCents: 15_000,
      availableCents: 36_500,
      claimedCents: 1_000,
      otherVoucherCount: 3,
    });
  });

  test('whose it is comes from the voucher, then its card', () => {
    expect(totals({ vouchers, memberId: ROBIN })).toMatchObject({
      voucherCents: 0,
      otherVoucherCount: 1,
    });
    expect(totals({ vouchers, memberId: JAMIE })).toMatchObject({
      voucherCents: 15_000,
      otherVoucherCount: 0,
    });
  });
});

describe('annual fees', () => {
  const cards = fixtureHousehold().cards;
  const withCard = (id: string, over: Partial<CardInstance>) =>
    cards.map((card) => (card.id === id ? { ...card, ...over } : card));

  test('are added up over the open cards', () => {
    expect(totals()).toMatchObject({ feeCents: 34_500, feeCardCount: 2 });
    expect(totals({ memberId: JAMIE })).toMatchObject({ feeCents: 25_000, feeCardCount: 1 });
  });

  test('leave out a waived card, by the household or by the card', () => {
    expect(totals({ settings: { feeWaived: true } })).toMatchObject({
      feeCents: 0,
      feeCardCount: 0,
    });
    expect(totals({ cards: withCard(CARD, { feeWaived: true }) })).toMatchObject({
      feeCents: 25_000,
    });
    expect(
      totals({ settings: { feeWaived: true }, cards: withCard(CARD, { feeWaived: false }) }),
    ).toMatchObject({ feeCents: 9_500, feeCardCount: 1 });
  });

  test('leave out closed cards and authorized-user cards', () => {
    expect(totals({ cards: withCard(CARD, { status: 'closed' }) }).feeCents).toBe(25_000);
    expect(totals({ cards: withCard(CARD, { isAuthorizedUser: true }) }).feeCents).toBe(25_000);
  });
});
