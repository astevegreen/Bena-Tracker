import { expect, test } from 'vitest';
import type { BenefitDefinition, LedgerEvent } from '../../../src/shared/domain/index.ts';
import { foldLedger } from '../../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../../src/shared/ledger/states.ts';
import { soonest } from '../../../src/widgets/expiring_soon/soonest.ts';
import { testCatalog } from '../../app/session.tsx';
import { CARD, claim, fixtureHousehold, JAMIE, ROBIN } from '../../data/fixture.ts';

type Extra = Partial<BenefitDefinition> & Pick<BenefitDefinition, 'frequency'>;

const benefit = (id: string, over: Extra): BenefitDefinition => ({
  id,
  name: id,
  category: 'other',
  valueCents: 1_000,
  ...over,
});

/** The first card's year starts on January 10. */
function listed(today: string, benefits: BenefitDefinition[], ...ledger: LedgerEvent[]) {
  const template = testCatalog.cards['example/everyday'];
  if (!template) throw new Error('The test catalog has no everyday card');
  const states = benefitStates({
    cards: fixtureHousehold()
      .cards.filter((card) => card.id === CARD)
      .map((card) => ({ ...card, perCardholderMemberIds: [ROBIN, JAMIE] })),
    catalog: { cards: { 'example/everyday': { ...template, benefits } } },
    ledger: foldLedger(ledger),
    today,
  });
  return soonest(states, today).map((s) =>
    [s.benefit.id, s.memberId, s.period.lastDay, s.remainingCents]
      .filter((part) => part !== undefined)
      .join(' '),
  );
}

const monthly = benefit('monthly', { frequency: 'monthly' });
const quarterly = benefit('quarterly', { frequency: 'quarterly' });
const annual = benefit('annual', { frequency: 'annual' });

test('a monthly credit is listed from the first day of its month to the last', () => {
  expect(listed('2030-01-01', [monthly])).toEqual(['monthly 2030-01-31 1000']);
  expect(listed('2030-01-31', [monthly])).toEqual(['monthly 2030-01-31 1000']);
  expect(listed('2030-02-01', [monthly])).toEqual(['monthly 2030-02-28 1000']);
});

test('a longer credit comes in when its reset is 45 days away', () => {
  // It resets on April 1.
  expect(listed('2030-02-14', [quarterly])).toEqual([]);
  expect(listed('2030-02-15', [quarterly])).toEqual(['quarterly 2030-03-31 1000']);
});

test('at a year’s end every period closes on the same day, the larger credit first', () => {
  const large = benefit('large', { frequency: 'annual', valueCents: 20_000 });
  const priceless = benefit('priceless', { frequency: 'monthly', valueCents: null });
  expect(listed('2030-12-31', [priceless, monthly, large, quarterly])).toEqual([
    'large 2030-12-31 20000',
    'monthly 2030-12-31 1000',
    'quarterly 2030-12-31 1000',
    'priceless 2030-12-31 ',
  ]);
});

test('soonest first, whatever the order they come in', () => {
  expect(listed('2030-12-01', [benefit('year', { frequency: 'cardmember_year' }), annual])).toEqual(
    ['annual 2030-12-31 1000', 'year 2031-01-09 1000'],
  );
});

test('a cardmember year ends the day before the card’s renewal day', () => {
  const year = benefit('year', { frequency: 'cardmember_year' });
  expect(listed('2030-01-09', [year])).toEqual(['year 2030-01-09 1000']);
  // The day it starts again, the next reset is a year off.
  expect(listed('2030-01-10', [year])).toEqual([]);
});

test('a per-person credit is listed for each who still has some', () => {
  const each = benefit('each', { frequency: 'monthly', perCardholder: true });
  expect(
    listed(
      '2030-03-15',
      [each],
      claim({ eventId: 'a', benefitId: 'each', memberId: ROBIN, amountCents: 1_000 }),
    ),
  ).toEqual([`each ${JAMIE} 2030-03-31 1000`]);
});

test('a partly used credit stays with what is left, pending amounts counted', () => {
  expect(
    listed(
      '2030-03-15',
      [monthly],
      claim({ eventId: 'a', benefitId: 'monthly', amountCents: 300 }),
      claim({ eventId: 'b', benefitId: 'monthly', amountCents: 200, status: 'pending' }),
    ),
  ).toEqual(['monthly 2030-03-31 500']);
});

test('used, wholly pending, locked and worthless ones are left out', () => {
  expect(
    listed(
      '2030-03-15',
      [
        benefit('used', { frequency: 'monthly' }),
        benefit('posting', { frequency: 'monthly' }),
        benefit('locked', {
          frequency: 'monthly',
          unlock: { spendCents: 99_000_000, period: 'calendar_year' },
        }),
        benefit('nothing', { frequency: 'monthly', valueCents: 0 }),
      ],
      claim({ eventId: 'a', benefitId: 'used', amountCents: 1_000 }),
      claim({ eventId: 'b', benefitId: 'posting', amountCents: 1_000, status: 'pending' }),
    ),
  ).toEqual([]);
});

test('one with no end is left out, and one that ends for good is listed', () => {
  expect(
    listed('2030-03-15', [
      benefit('once', { frequency: 'one_time' }),
      benefit('rolling', { frequency: 'multi_year', everyYears: 4 }),
      benefit('last', { frequency: 'annual', effectiveTo: '2030-03-20' }),
    ]),
  ).toEqual(['last 2030-03-20 1000']);
});

test('a rolling credit with some left is listed once its window is about to close', () => {
  const rolling = benefit('rolling', { frequency: 'multi_year', everyYears: 4 });
  const used = claim({
    eventId: 'a',
    benefitId: 'rolling',
    claimedOn: '2026-04-01',
    periodKey: 'MY2026-04-01',
    amountCents: 400,
  });
  expect(listed('2030-03-15', [rolling], used)).toEqual(['rolling 2030-03-31 600']);
});

test('cards and their holders share one list, a tie going to the card that comes first', () => {
  const template = testCatalog.cards['example/everyday'];
  if (!template) throw new Error('The test catalog has no everyday card');
  const { cards } = fixtureHousehold();
  const states = benefitStates({
    cards,
    catalog: {
      cards: {
        'example/everyday': { ...template, benefits: [quarterly, monthly] },
        'example/travel': { ...template, benefits: [monthly] },
      },
    },
    ledger: foldLedger([]),
    today: '2030-03-15',
  });
  expect(soonest(states, '2030-03-15').map((s) => `${s.card.label} ${s.benefit.id}`)).toEqual(
    cards.flatMap((card) =>
      card.templateId === 'example/everyday'
        ? [`${card.label} quarterly`, `${card.label} monthly`]
        : [`${card.label} monthly`],
    ),
  );
  expect(new Set(states.map((s) => s.card.cardholderId)).size).toBeGreaterThan(1);
});
