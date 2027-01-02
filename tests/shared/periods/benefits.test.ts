import { describe, expect, test } from 'vitest';
import type { BenefitDefinition } from '../../../src/shared/domain/index.ts';
import {
  valueInPeriod,
  versionForPeriod,
  versionOn,
} from '../../../src/shared/periods/benefits.ts';
import { windowOfKey } from '../../../src/shared/periods/periods.ts';

const benefit = (over: Partial<BenefitDefinition>): BenefitDefinition => ({
  id: 'dining',
  name: 'Dining credit',
  category: 'dining',
  frequency: 'annual',
  valueCents: 10_000,
  ...over,
});

const window = (key: string) => {
  const found = windowOfKey(key, '2024-05-15');
  if (!found) throw new Error(`No window: ${key}`);
  return found;
};

const old = benefit({ valueCents: 10_000, effectiveTo: '2027-06-30' });
const current = benefit({ valueCents: 20_000, effectiveFrom: '2027-07-01' });
const other = benefit({ id: 'hotel', valueCents: 5_000 });
// Out of order on purpose: the catalog doesn't promise one.
const changed = [other, current, old];
const ended = [benefit({ effectiveFrom: '2026-03-01', effectiveTo: '2027-06-30' })];
// Annual until the middle of 2027, monthly since.
const monthly = benefit({ frequency: 'monthly', valueCents: 1_000, effectiveFrom: '2027-07-01' });
const split = [old, monthly];

test.each([
  ['a date long before', changed, '1999-01-01', old],
  ['the last day of the old version', changed, '2027-06-30', old],
  ['the first day of the new one', changed, '2027-07-01', current],
  ['the day before it began', ended, '2026-02-28', null],
  ['its first day', ended, '2026-03-01', ended[0]],
  ['the day after it ended', ended, '2027-07-01', null],
  ['a benefit that is not there', [other], '2027-07-01', null],
])('versionOn: %s', (_name, versions, date, expected) => {
  expect(versionOn(versions, 'dining', date)).toBe(expected);
});

describe('versionForPeriod', () => {
  test.each([
    ['this year, before the change', changed, '2027', '2027-06-30', old],
    ['this year, after the change', changed, '2027', '2027-07-01', current],
    ['the year of the change, looked back on', changed, '2027', '2028-01-01', current],
    ['a year before the change stays as it was', changed, '2026', '2027-12-01', old],
    ['a year before the change, looked back on', changed, '2026', '2028-07-01', old],
    ['next year, before the change', changed, '2028', '2027-01-15', current],
    ['this year, after the end', ended, '2027', '2027-07-01', ended[0]],
    ['the year it ended in, looked back on', ended, '2027', '2028-01-01', ended[0]],
    ['the year it began in', ended, '2026', '2027-02-01', ended[0]],
    ['the annual half of a year that turned monthly', split, '2027', '2028-01-01', old],
    ['the same year, looked at while monthly', split, '2027', '2027-09-01', old],
    ['a month after the turn', split, '2027-08', '2028-01-01', monthly],
    ['a month before the turn, which had no monthly value', split, '2027-03', '2028-01-01', null],
    ['a year before it began', ended, '2025', '2027-02-01', null],
    ['a year after it ended', ended, '2028', '2027-02-01', null],
  ])('%s', (_name, versions, key, today, expected) => {
    expect(versionForPeriod(versions, 'dining', window(key), today)).toBe(expected);
  });

  test('the latest of several that end inside the period', () => {
    const first = benefit({ effectiveTo: '2027-02-28' });
    const second = benefit({ effectiveFrom: '2027-03-01', effectiveTo: '2027-05-31' });
    for (const versions of [
      [first, second],
      [second, first],
    ]) {
      expect(versionForPeriod(versions, 'dining', window('2027'), '2028-01-01')).toBe(second);
    }
  });

  test('a period without an end', () => {
    const open = { key: 'ONCE', firstDay: '2027-05-01', lastDay: null, resetsOn: null };
    const once = changed.map((b) => ({ ...b, frequency: 'one_time' as const }));
    expect(versionForPeriod(once, 'dining', open, '2027-06-01')).toBe(once[2]);
    expect(versionForPeriod(once, 'dining', open, '2027-04-01')).toBe(once[1]);
  });

  test.each([
    ['monthly', '2027-05'],
    ['quarterly', '2027-Q2'],
    ['semi_annual', '2027-H1'],
    ['annual', '2027'],
    ['cardmember_year', 'CY2027'],
  ] as const)('a %s benefit is judged by %s and by no other kind of period', (frequency, key) => {
    const only = benefit({ frequency });
    const found = ['2027-05', '2027-Q2', '2027-H1', '2027', 'CY2027'].filter(
      (k) => versionForPeriod([only], 'dining', window(k), '2028-09-01') === only,
    );
    expect(found).toEqual([key]);
  });
});

test.each<[string, Partial<BenefitDefinition>, string, number | null]>([
  ['an ordinary month', { monthlyValueCents: { '12': 3_500 } }, '2027-11', 1_500],
  ['a month of its own', { monthlyValueCents: { '12': 3_500 } }, '2027-12', 3_500],
  ['a one-digit month', { monthlyValueCents: { '1': 900 } }, '2027-01', 900],
  ['October is not January', { monthlyValueCents: { '1': 900 } }, '2027-10', 1_500],
  ['a month worth nothing', { monthlyValueCents: { '2': 0 } }, '2027-02', 0],
  ['no override', {}, '2027-12', 1_500],
  ['no dollar value', { valueCents: null }, '2027-12', null],
  ['not monthly', { frequency: 'annual', monthlyValueCents: { '1': 900 } }, '2027', 1_500],
])('valueInPeriod: %s', (_name, over, key, expected) => {
  const definition = benefit({ frequency: 'monthly', valueCents: 1_500, ...over });
  expect(valueInPeriod(definition, window(key))).toBe(expected);
});
