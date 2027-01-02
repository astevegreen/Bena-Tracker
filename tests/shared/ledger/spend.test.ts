import { describe, expect, test } from 'vitest';
import type {
  LedgerEvent,
  SignupBonus,
  SpendCounterRef,
} from '../../../src/shared/domain/index.ts';
import {
  correctedSpend,
  countersFor,
  readCounter,
  restoredSpend,
  spendApplied,
  spendToReverse,
} from '../../../src/shared/ledger/spend.ts';
import { card, claim, voidOf } from './fixtures.ts';

const period = (periodKey: string): SpendCounterRef => ({ kind: 'period', periodKey });
const BONUS: SpendCounterRef = { kind: 'signup_bonus' };
const bonus = (over: Partial<SignupBonus> = {}): SignupBonus => ({
  targetCents: 400_000,
  spend: { cents: 12_300 },
  deadline: '2027-06-30',
  completed: false,
  ...over,
});

test.each([
  ['before the renewal', card(), '2027-05-14', [period('2027'), period('CY2026')]],
  ['from the renewal on', card(), '2027-05-15', [period('2027'), period('CY2027')]],
  [
    'on the last day of a bonus',
    card({ signupBonus: bonus() }),
    '2027-06-30',
    [period('2027'), period('CY2027'), BONUS],
  ],
  [
    'after the deadline',
    card({ signupBonus: bonus() }),
    '2027-07-01',
    [period('2027'), period('CY2027')],
  ],
  [
    'that a later statement already has',
    card({ spendByPeriod: { '2027': { cents: 1, asOf: '2027-06-02' } } }),
    '2027-06-01',
    [period('CY2027')],
  ],
  [
    'on the day of the statement',
    card({ spendByPeriod: { '2027': { cents: 1, asOf: '2027-06-01' } } }),
    '2027-06-01',
    [period('2027'), period('CY2027')],
  ],
  [
    'with the bonus earned',
    card({ signupBonus: bonus({ completed: true }) }),
    '2027-06-01',
    [period('2027'), period('CY2027')],
  ],
])('the counters of a purchase %s', (_name, instance, date, expected) => {
  expect(countersFor(instance, date)).toEqual(expected);
  expect(spendApplied(instance, date, 999)).toEqual({
    cents: 999,
    signupBonus: expected.includes(BONUS),
    periodKeys: expected.flatMap((c) => (c.kind === 'period' ? [c.periodKey] : [])),
  });
});

test('readCounter', () => {
  const instance = card({
    signupBonus: bonus(),
    spendByPeriod: { '2027': { cents: 500, asOf: '2027-02-01' } },
  });
  expect(readCounter(instance, period('2027'))).toEqual({ cents: 500, asOf: '2027-02-01' });
  expect(readCounter(instance, period('CY2027'))).toEqual({ cents: 0 });
  expect(readCounter(card(), period('2027'))).toEqual({ cents: 0 });
  expect(readCounter(instance, BONUS)).toEqual({ cents: 12_300 });
  expect(readCounter(card(), BONUS)).toBeNull();
});

describe('spendToReverse', () => {
  const logged = claim('a', {
    claimedOn: '2027-03-10',
    updatedAt: '2027-03-12T18:00:00.000Z',
    spend: { cents: 5_000, signupBonus: true, periodKeys: ['2027', 'CY2026'] },
  });
  const all = [period('2027'), period('CY2026'), BONUS];

  test('a claim without a purchase', () => {
    expect(spendToReverse(claim('a'), card({ signupBonus: bonus() }))).toEqual([]);
  });

  test.each<[string, string | undefined, boolean]>([
    ['never set from a statement', undefined, true],
    ['set before the claim was logged', '2027-03-12T17:59:59.000Z', true],
    ['set after the claim was logged', '2027-03-12T18:00:01.000Z', false],
  ])('counters %s', (_name, setAt, reversed) => {
    // The statement's own day decides nothing here.
    const counter = { cents: 9_000, ...(setAt && { asOf: '2027-03-10', setAt }) };
    const instance = card({
      signupBonus: bonus({ spend: counter }),
      spendByPeriod: { '2027': counter, CY2026: counter },
    });
    expect(spendToReverse(logged, instance)).toEqual(reversed ? all : []);
  });

  test('each counter on its own', () => {
    const instance = card({
      signupBonus: bonus(),
      spendByPeriod: {
        '2027': { cents: 1, setAt: '2027-04-01T00:00:00.000Z' },
        CY2026: { cents: 1 },
      },
    });
    expect(spendToReverse(logged, instance)).toEqual([period('CY2026'), BONUS]);
  });

  test('a bonus completed or past its deadline since then is still reversed', () => {
    const instance = card({ signupBonus: bonus({ completed: true, deadline: '2027-03-01' }) });
    expect(spendToReverse(logged, instance)).toEqual(all);
  });

  test('a bonus that was removed is not, nor one the claim never counted toward', () => {
    expect(spendToReverse(logged, card())).toEqual(all.slice(0, 2));
    const noBonus = claim('b', { spend: { cents: 1, signupBonus: false, periodKeys: ['2027'] } });
    expect(spendToReverse(noBonus, card({ signupBonus: bonus() }))).toEqual([period('2027')]);
  });
});

describe('correctedSpend', () => {
  const at = '2027-03-10T18:00:00.000Z';
  const spend = { cents: 5_000, signupBonus: true, periodKeys: ['2027', 'CY2026'] };
  const logged = claim('a', { updatedAt: at, spend });
  const larger = { ...spend, cents: 6_000 };
  const since = { cents: 90_000, asOf: '2027-03-11', setAt: '2027-03-11T09:00:00.000Z' };

  test('counts wherever the first claim is taken back', () => {
    expect(correctedSpend(logged, card({ signupBonus: bonus() }), larger)).toEqual(larger);
  });

  test('leaves out a counter that was set from a statement since', () => {
    const instance = card({ signupBonus: bonus(), spendByPeriod: { '2027': since } });
    expect(correctedSpend(logged, instance, larger)).toEqual({ ...larger, periodKeys: ['CY2026'] });
    const settledBonus = card({ signupBonus: bonus({ spend: since }) });
    expect(correctedSpend(logged, settledBonus, larger)).toEqual({ ...larger, signupBonus: false });
  });

  test('a counter the first claim never touched is added to', () => {
    const moved = { cents: 6_000, signupBonus: false, periodKeys: ['2026'] };
    const instance = card({ spendByPeriod: { '2026': since, '2027': since } });
    expect(correctedSpend(logged, instance, moved)).toEqual(moved);
  });
});

describe('restoredSpend', () => {
  const spend = { cents: 5_000, signupBonus: true, periodKeys: ['2027'] };
  const logged = claim('a', { spend, updatedAt: '2027-03-10T18:00:00.000Z' });
  const undone = voidOf('b', logged);
  const saved = card({
    signupBonus: bonus({ spend: { cents: 20_000 } }),
    spendByPeriod: { '2027': { cents: 30_000 } },
  });
  const counted = (backup: LedgerEvent[], merged: LedgerEvent[], from = saved) => {
    const restored = restoredSpend(from, backup, merged);
    return [BONUS, period('2027')].map((ref) => readCounter(restored, ref)?.cents);
  };

  test.each<[string, LedgerEvent[], LedgerEvent[], number[]]>([
    ['in both', [logged], [logged], [20_000, 30_000]],
    ['logged after the backup', [], [logged], [25_000, 35_000]],
    ['logged and undone after it', [], [logged, undone], [20_000, 30_000]],
    ['undone after it', [logged], [undone, logged], [15_000, 25_000]],
    ['undone before it', [logged, undone], [logged, undone], [20_000, 30_000]],
  ])('a claim %s', (_name, backup, merged, cents) => {
    expect(counted(backup, merged)).toEqual(cents);
  });

  test('a counter set from a later statement has the purchase already', () => {
    const since = { cents: 90_000, asOf: '2027-03-11', setAt: '2027-03-11T09:00:00.000Z' };
    expect(counted([], [logged], { ...saved, spendByPeriod: { '2027': since } })).toEqual([
      25_000, 90_000,
    ]);
  });

  test('another card’s claim changes nothing', () => {
    const other = { ...logged, cardInstanceId: 'another' };
    expect(restoredSpend(saved, [], [other])).toBe(saved);
  });
});
