import { describe, expect, test } from 'vitest';
import type {
  BenefitDefinition,
  CardInstance,
  ClaimEvent,
  LedgerEvent,
} from '../../../src/shared/domain/index.ts';
import { foldLedger } from '../../../src/shared/ledger/fold.ts';
import {
  type BenefitState,
  benefitStates,
  draftClaim,
  longLivedBenefits,
} from '../../../src/shared/ledger/states.ts';
import { benefit, card, catalogOf, claim, seeded, shuffled, template, voidOf } from './fixtures.ts';

const statesOf = (
  benefits: BenefitDefinition[],
  events: LedgerEvent[],
  today: string,
  cards: CardInstance[] = [card()],
) =>
  benefitStates({
    cards,
    catalog: catalogOf(template(benefits)),
    ledger: foldLedger(events),
    today,
  });

/** The state, where there is exactly one. */
function stateOf(
  definition: BenefitDefinition | BenefitDefinition[],
  events: LedgerEvent[],
  today: string,
  instance: CardInstance = card(),
): BenefitState {
  const states = statesOf([definition].flat(), events, today, [instance]);
  expect(states).toHaveLength(1);
  return states[0] as BenefitState;
}

const ids = (claims: readonly ClaimEvent[]) => claims.map((c) => c.eventId);

describe('status and amounts', () => {
  const posted = (cents: number) => claim(`c${cents}`, { amountCents: cents });
  const pending = (cents: number) => claim(`p${cents}`, { amountCents: cents, status: 'pending' });

  test.each<[string, number | null, ClaimEvent[], Partial<BenefitState>]>([
    ['nothing logged', 1_000, [], { status: 'available', remainingCents: 1_000 }],
    ['some left', 1_000, [posted(400)], { status: 'partial', remainingCents: 600 }],
    [
      'some pending, some left',
      1_000,
      [pending(400)],
      { status: 'partial', remainingCents: 600, claimedCents: 0, pendingCents: 400 },
    ],
    [
      'nothing left, part pending',
      1_000,
      [posted(400), pending(600)],
      { status: 'pending', remainingCents: 0, claimedCents: 400, pendingCents: 600 },
    ],
    ['used up', 1_000, [posted(400), posted(600)], { status: 'claimed', remainingCents: 0 }],
    [
      'over-claimed',
      1_000,
      [posted(700), posted(900)],
      { status: 'claimed', remainingCents: 0, claimedCents: 1_600 },
    ],
    [
      'posted in full, with more pending',
      1_000,
      [posted(1_000), pending(5)],
      { status: 'claimed' },
    ],
    ['no dollar value', null, [], { status: 'available', valueCents: null, remainingCents: null }],
    ['no dollar value, used', null, [posted(0)], { status: 'claimed', remainingCents: null }],
    ['no dollar value, pending', null, [pending(0)], { status: 'pending', remainingCents: null }],
  ])('%s', (_name, valueCents, events, expected) => {
    expect(stateOf(benefit({ valueCents }), events, '2027-03-15')).toMatchObject(expected);
  });

  test('a voided claim gives its value back', () => {
    const used = claim('a', { amountCents: 1_000 });
    const state = stateOf(benefit(), [voidOf('v', used), used], '2027-03-15');
    expect(state).toMatchObject({ status: 'available', remainingCents: 1_000, claims: [] });
  });

  test('a month with a value of its own', () => {
    const definition = benefit({ monthlyValueCents: { '12': 3_500 } });
    expect(stateOf(definition, [], '2027-11-30').valueCents).toBe(1_000);
    expect(stateOf(definition, [], '2027-12-01').valueCents).toBe(3_500);
  });
});

describe('recurring periods', () => {
  test('a claim counts where its key says, not where its day falls', () => {
    const late = claim('a', { periodKey: '2027-04', claimedOn: '2027-03-31', status: 'pending' });
    expect(stateOf(benefit(), [late], '2027-03-31').claims).toEqual([]);
    expect(ids(stateOf(benefit(), [late], '2027-04-01').claims)).toEqual(['a']);
  });

  test('a cardmember year that renews on 29 February', () => {
    const definition = benefit({ frequency: 'cardmember_year' });
    const instance = card({ renewalDate: '2024-02-29' });
    const used = claim('a', { periodKey: 'CY2027', claimedOn: '2027-02-28', amountCents: 1_000 });
    expect(stateOf(definition, [used], '2028-02-28', instance)).toMatchObject({
      status: 'claimed',
      period: { key: 'CY2027', lastDay: '2028-02-28', resetsOn: '2028-02-29' },
    });
    expect(stateOf(definition, [used], '2028-02-29', instance).status).toBe('available');
  });
});

describe('effective dating', () => {
  const annual = (over: Partial<BenefitDefinition>) => benefit({ frequency: 'annual', ...over });
  const fullYear = { key: '2027', firstDay: '2027-01-01', lastDay: '2027-12-31' };

  test('a new value in the middle of a year keeps the claims and the period', () => {
    const versions = [
      annual({ valueCents: 1_000, effectiveTo: '2027-06-30' }),
      annual({ valueCents: 1_500, effectiveFrom: '2027-07-01' }),
    ];
    const used = claim('a', { periodKey: '2027', amountCents: 1_000 });
    const before = stateOf(versions, [used], '2027-06-30');
    const after = stateOf(versions, [used], '2027-07-01');
    expect(before).toMatchObject({ status: 'claimed', remainingCents: 0 });
    expect(after).toMatchObject({ status: 'partial', remainingCents: 500 });
    expect(before.period).toEqual({ ...fullYear, resetsOn: '2028-01-01' });
    expect(after.period).toEqual(before.period);
    expect(after.key).toBe(before.key);
  });

  test('a new frequency ends the old period and starts its own', () => {
    const versions = [
      annual({ effectiveTo: '2027-06-30' }),
      benefit({ valueCents: 100, effectiveFrom: '2027-07-01' }),
    ];
    const used = claim('a', { periodKey: '2027', amountCents: 400 });
    expect(stateOf(versions, [used], '2027-06-30')).toMatchObject({
      period: { ...fullYear, lastDay: '2027-06-30', resetsOn: '2027-07-01' },
      remainingCents: 600,
    });
    expect(stateOf(versions, [used], '2027-07-01')).toMatchObject({
      period: { key: '2027-07', resetsOn: '2027-08-01' },
      remainingCents: 100,
      claims: [],
    });
  });

  test.each([
    ['inside the period', '2027-10-15', '2027-10-15', null],
    ['with the period', '2027-12-31', '2027-12-31', null],
    ['after the period', '2028-01-15', '2027-12-31', '2028-01-01'],
  ])('a benefit that ends for good %s', (_name, effectiveTo, lastDay, resetsOn) => {
    const state = stateOf(annual({ effectiveTo }), [], '2027-03-15');
    expect(state.period).toEqual({ ...fullYear, lastDay, resetsOn });
  });

  test('a benefit that comes back after a gap is lost on its last day, not at the end of the period', () => {
    const versions = [
      benefit({ effectiveTo: '2027-03-15' }),
      benefit({ effectiveFrom: '2027-07-01' }),
    ];
    expect(stateOf(versions, [], '2027-03-10').period).toMatchObject({
      key: '2027-03',
      lastDay: '2027-03-15',
      resetsOn: '2027-07-01',
    });
  });

  test('not listed before it starts or after it ends', () => {
    const definition = annual({ effectiveFrom: '2027-02-01', effectiveTo: '2027-10-15' });
    const count = (today: string) => statesOf([definition], [], today).length;
    expect(['2027-01-31', '2027-02-01', '2027-10-15', '2027-10-16'].map(count)).toEqual([
      0, 1, 1, 0,
    ]);
  });
});

describe('a benefit that comes back years after its last use', () => {
  const rolling = benefit({ frequency: 'multi_year', everyYears: 4, valueCents: 12_000 });
  const use = (id: string, claimedOn: string, over: Partial<ClaimEvent> = {}) =>
    claim(id, { claimedOn, periodKey: `MY${claimedOn}`, amountCents: 5_000, ...over });
  const fresh = (today: string) => ({
    key: `MY${today}`,
    firstDay: today,
    lastDay: null,
    resetsOn: null,
  });

  test('never used: a window that opens today', () => {
    const state = stateOf(rolling, [], '2027-03-15');
    expect(state.period).toEqual(fresh('2027-03-15'));
    expect(state).toMatchObject({ status: 'available', remainingCents: 12_000 });
  });

  test('a later part joins the window and moves its reset', () => {
    const events = [use('a', '2027-05-03'), use('b', '2029-01-10', { periodKey: 'MY2027-05-03' })];
    const state = stateOf(rolling, events, '2031-06-01');
    expect(state.period).toEqual({
      key: 'MY2027-05-03',
      firstDay: '2027-05-03',
      lastDay: '2033-01-09',
      resetsOn: '2033-01-10',
    });
    expect(state).toMatchObject({ status: 'partial', remainingCents: 2_000 });
  });

  test('available again from the reset day', () => {
    const events = [use('a', '2027-05-03')];
    expect(ids(stateOf(rolling, events, '2031-05-02').claims)).toEqual(['a']);
    expect(stateOf(rolling, events, '2031-05-03').period).toEqual(fresh('2031-05-03'));
  });

  test('a claim on the reset day opens the next window', () => {
    const events = [use('a', '2027-05-03'), use('b', '2031-05-03')];
    const state = stateOf(rolling, events, '2032-01-01');
    expect(state.period).toMatchObject({ key: 'MY2031-05-03', resetsOn: '2035-05-03' });
    expect(ids(state.claims)).toEqual(['b']);
  });

  test('a window opened on 29 February', () => {
    const fiveYears = { ...rolling, everyYears: 5 };
    const events = [use('a', '2028-02-29')];
    expect(stateOf(rolling, events, '2028-03-01').period.resetsOn).toBe('2032-02-29');
    expect(stateOf(fiveYears, events, '2028-03-01').period.resetsOn).toBe('2033-02-28');
  });

  test('two devices that opened it under different keys share one window', () => {
    const events = [use('b', '2027-05-05'), use('a', '2027-05-03')];
    const state = stateOf(rolling, events, '2027-06-01');
    expect(state.period).toMatchObject({ key: 'MY2027-05-03', resetsOn: '2031-05-05' });
    expect(state).toMatchObject({ claimedCents: 10_000, remainingCents: 2_000 });
    expect(ids(state.claims)).toEqual(['a', 'b']);
  });

  test('voiding the last claim lets the earlier ones decide again', () => {
    const last = use('b', '2029-01-10', { periodKey: 'MY2027-05-03' });
    const events = [use('a', '2027-05-03'), last, voidOf('v', last)];
    expect(stateOf(rolling, events, '2031-05-02').period.resetsOn).toBe('2031-05-03');
    expect(stateOf(rolling, events, '2031-05-03').period).toEqual(fresh('2031-05-03'));
  });

  test('claims after today do not hide the window that holds it', () => {
    const events = [use('a', '2027-05-03'), use('b', '2031-05-03')];
    expect(ids(stateOf(rolling, events, '2030-01-01').claims)).toEqual(['a']);
    expect(stateOf(rolling, events, '2027-05-02').period).toEqual(fresh('2027-05-02'));
  });

  test('a claim from when it was yearly still starts the wait', () => {
    const state = stateOf(rolling, [use('a', '2027-05-03', { periodKey: '2027' })], '2028-01-01');
    expect(state.period).toMatchObject({ key: 'MY2027-05-03', resetsOn: '2031-05-03' });
  });

  test('ends early when the benefit does', () => {
    const ending = { ...rolling, effectiveTo: '2029-12-31' };
    const end = { lastDay: '2029-12-31', resetsOn: null };
    expect(stateOf(ending, [], '2027-03-15').period).toMatchObject(end);
    expect(stateOf(ending, [use('a', '2027-05-03')], '2027-06-01').period).toMatchObject(end);
  });
});

test('a one-time benefit is used by a claim at any time', () => {
  const once = benefit({ frequency: 'one_time' });
  expect(stateOf(once, [], '2027-03-15')).toMatchObject({
    status: 'available',
    period: { key: 'ONCE', firstDay: '2027-03-15', lastDay: null, resetsOn: null },
  });
  const used = claim('a', { periodKey: 'ONCE', claimedOn: '2019-08-01', amountCents: 1_000 });
  expect(stateOf(once, [used], '2027-03-15')).toMatchObject({
    status: 'claimed',
    period: { key: 'ONCE', firstDay: '2019-08-01', lastDay: null, resetsOn: null },
  });
});

describe('a spend threshold', () => {
  const locked = (period: 'calendar_year' | 'cardmember_year') =>
    benefit({ frequency: 'annual', unlock: { spendCents: 50_000, period } });
  const spent = card({ spendByPeriod: { '2027': { cents: 50_000 }, CY2026: { cents: 49_999 } } });

  test.each([
    ['calendar_year', '2027-03-15', 'available', 50_000],
    ['calendar_year', '2028-01-01', 'locked', 0],
    ['cardmember_year', '2027-05-14', 'locked', 49_999],
    ['cardmember_year', '2027-05-15', 'locked', 0],
  ] as const)('counts the %s that holds %s', (period, today, status, spentCents) => {
    expect(stateOf(locked(period), [], today, spent)).toMatchObject({
      status,
      unlock: { neededCents: 50_000, spentCents },
    });
  });

  test('is absent without one', () => {
    expect('unlock' in stateOf(benefit(), [], '2027-03-15')).toBe(false);
  });
});

describe('which states there are', () => {
  const both = ['robin', 'sasha'];

  test('one per person, each with their own claims', () => {
    const definition = benefit({ perCardholder: true });
    const events = [
      claim('a', { memberId: 'robin', amountCents: 1_000 }),
      claim('b', { memberId: 'sasha', amountCents: 300 }),
      claim('c'),
    ];
    const shared = card({ perCardholderMemberIds: both });
    const states = statesOf([definition], events, '2027-03-15', [shared]);
    expect(states.map((s) => [s.memberId, s.status, ids(s.claims)])).toEqual([
      ['robin', 'claimed', ['a']],
      ['sasha', 'partial', ['b']],
    ]);
    expect(stateOf(definition, events, '2027-03-15').memberId).toBe('robin');
  });

  test('each person has a rolling window of their own', () => {
    const definition = benefit({ frequency: 'multi_year', everyYears: 4, perCardholder: true });
    const used = claim('a', {
      memberId: 'sasha',
      claimedOn: '2026-01-05',
      periodKey: 'MY2026-01-05',
    });
    const shared = card({ perCardholderMemberIds: both });
    const states = statesOf([definition], [used], '2027-03-15', [shared]);
    expect(states.map((s) => s.period.key)).toEqual(['MY2027-03-15', 'MY2026-01-05']);
  });

  test('in card order, then template order, without closed or unknown cards', () => {
    const benefits = [
      benefit({ id: 'hotel', effectiveTo: '2027-01-31' }),
      benefit({ id: 'dining' }),
      benefit({ id: 'hotel', effectiveFrom: '2027-02-01' }),
    ];
    const cards = [
      card({ id: 'card-2' }),
      card({ id: 'card-3', status: 'closed', closedOn: '2027-01-01' }),
      card({ id: 'card-4', templateId: 'bank/gone' }),
      card({ id: 'card-1' }),
    ];
    const states = statesOf(benefits, [claim('a')], '2027-03-15', cards);
    expect(states.map((s) => [s.card.id, s.benefit.id, s.status])).toEqual([
      ['card-2', 'hotel', 'available'],
      ['card-2', 'dining', 'available'],
      ['card-1', 'hotel', 'available'],
      ['card-1', 'dining', 'partial'],
    ]);
    expect(new Set(states.map((s) => s.key)).size).toBe(states.length);
  });

  test('a product change swaps the template the day after its last day', () => {
    const catalog = catalogOf(
      template([benefit({ id: 'old' })], 'bank/old'),
      template([benefit({ id: 'new' })], 'bank/one'),
    );
    const changed = card({ previousTemplates: [{ templateId: 'bank/old', until: '2027-03-14' }] });
    const offered = (today: string) =>
      benefitStates({ cards: [changed], catalog, ledger: foldLedger([]), today }).map((s) => [
        s.template.id,
        s.benefit.id,
      ]);
    expect(offered('2027-03-14')).toEqual([['bank/old', 'old']]);
    expect(offered('2027-03-15')).toEqual([['bank/one', 'new']]);
  });

  test('the same whatever order the events come in', () => {
    const benefits = [
      benefit(),
      benefit({ id: 'travel', frequency: 'multi_year', everyYears: 4 }),
      benefit({ id: 'welcome', frequency: 'one_time' }),
    ];
    const trip = (id: string, claimedOn: string) =>
      claim(id, { benefitId: 'travel', claimedOn, periodKey: `MY${claimedOn}`, amountCents: 100 });
    const undone = trip('t3', '2027-03-01');
    const events = [
      claim('a'),
      claim('b', { status: 'pending' }),
      trip('t1', '2021-06-01'),
      trip('t2', '2026-06-01'),
      undone,
      voidOf('v', undone),
      claim('w', { benefitId: 'welcome', periodKey: 'ONCE', claimedOn: '2024-06-01' }),
    ];
    const expected = statesOf(benefits, events, '2027-03-15');
    expect(expected.map((s) => ids(s.claims))).toEqual([['a', 'b'], ['t2'], ['w']]);
    const random = seeded(11);
    for (let round = 0; round < 100; round += 1) {
      expect(statesOf(benefits, shuffled(events, random), '2027-03-15')).toEqual(expected);
    }
  });
});

test('longLivedBenefits', () => {
  const benefits = [
    benefit(),
    benefit({ id: 'welcome', frequency: 'one_time', perCardholder: true }),
    benefit({ id: 'travel', frequency: 'multi_year', everyYears: 4 }),
    benefit({ id: 'ended', frequency: 'one_time', effectiveTo: '2027-01-31' }),
  ];
  const cards = [
    card({ perCardholderMemberIds: ['robin', 'sasha'] }),
    card({ id: 'card-2', status: 'closed' }),
    card({ id: 'card-3', templateId: 'bank/gone' }),
  ];
  expect(longLivedBenefits(cards, catalogOf(template(benefits)), '2027-03-15')).toEqual([
    { cardInstanceId: 'card-1', benefitId: 'welcome' },
    { cardInstanceId: 'card-1', benefitId: 'travel' },
  ]);
});

describe('draftClaim', () => {
  const today = '2027-03-15';

  test('everything that is left, with no empty keys', () => {
    const draft = draftClaim(stateOf(benefit(), [claim('a')], today), { claimedOn: today });
    expect(Object.entries(draft).toSorted()).toEqual([
      ['amountCents', 600],
      ['benefitId', 'dining'],
      ['cardInstanceId', 'card-1'],
      ['claimedOn', today],
      ['periodKey', '2027-03'],
      ['status', 'claimed'],
    ]);
  });

  test('what the caller gives, and whose it is', () => {
    const given = {
      amountCents: 0,
      status: 'pending' as const,
      claimedOn: today,
      spend: { cents: 2_500, signupBonus: false, periodKeys: ['2027'] },
      notes: 'Lunch',
      externalUrl: 'https://example.com/receipt',
      eventId: 'e-1',
    };
    const state = stateOf(benefit({ perCardholder: true }), [], today);
    expect(draftClaim(state, given)).toEqual({
      ...given,
      cardInstanceId: 'card-1',
      benefitId: 'dining',
      memberId: 'robin',
      periodKey: '2027-03',
    });
  });

  test('0 for a benefit without a dollar value, or with nothing left', () => {
    const amount = (valueCents: number | null, events: ClaimEvent[]) =>
      draftClaim(stateOf(benefit({ valueCents }), events, today), { claimedOn: today }).amountCents;
    expect(amount(null, [])).toBe(0);
    expect(amount(300, [claim('a')])).toBe(0);
  });

  const used = claim('a', { claimedOn: '2025-05-03', periodKey: 'MY2025-05-03' });
  const rolling = benefit({ frequency: 'multi_year', everyYears: 4 });
  test.each<[string, BenefitDefinition | BenefitDefinition[], ClaimEvent[], string, string]>([
    ['last month', benefit(), [], '2027-02-28', '2027-02'],
    ['last quarter', benefit({ frequency: 'quarterly' }), [], '2026-12-31', '2026-Q4'],
    ['last half', benefit({ frequency: 'semi_annual' }), [], '2026-12-31', '2026-H2'],
    ['last year', benefit({ frequency: 'annual' }), [], '2026-12-31', '2026'],
    ['this card year', benefit({ frequency: 'cardmember_year' }), [], '2026-05-15', 'CY2026'],
    ['the card year before', benefit({ frequency: 'cardmember_year' }), [], '2026-05-14', 'CY2025'],
    ['one-time', benefit({ frequency: 'one_time' }), [], '2020-01-01', 'ONCE'],
    ['a new rolling window', rolling, [], today, 'MY2027-03-15'],
    ['a new rolling window, opened earlier', rolling, [], '2027-02-01', 'MY2027-02-01'],
    ['a new rolling window, opened tomorrow', rolling, [], '2027-03-16', 'MY2027-03-16'],
    ['the first day of the window', rolling, [used], '2025-05-03', 'MY2025-05-03'],
    ['inside the window', rolling, [used], today, 'MY2025-05-03'],
    ['the last day of the window', rolling, [used], '2029-05-02', 'MY2025-05-03'],
    ['the day it resets', rolling, [used], '2029-05-03', 'MY2029-05-03'],
    ['before the window', rolling, [used], '2025-05-02', 'MY2025-05-02'],
    [
      'a day when the benefit was still yearly',
      [
        benefit({ frequency: 'annual', effectiveTo: '2027-02-28' }),
        benefit({ effectiveFrom: '2027-03-01' }),
      ],
      [],
      '2027-02-28',
      '2027',
    ],
  ])('the period of its day: %s', (_name, definition, events, claimedOn, periodKey) => {
    const draft = draftClaim(stateOf(definition, events, today), { claimedOn });
    expect(draft).toMatchObject({ claimedOn, periodKey });
  });

  test('logging the draft uses the benefit up', () => {
    const logged = (draft: ReturnType<typeof draftClaim>) =>
      claim('b', { ...draft, eventId: 'b', updatedAt: '2027-03-15T12:00:00.000Z' });
    for (const definition of [benefit(), rolling, benefit({ frequency: 'one_time' })]) {
      const events = definition === rolling ? [used] : [];
      const state = stateOf(definition, events, today);
      const after = stateOf(
        definition,
        [...events, logged(draftClaim(state, { claimedOn: today }))],
        today,
      );
      expect(after).toMatchObject({ status: 'claimed', remainingCents: 0 });
    }
  });
});
