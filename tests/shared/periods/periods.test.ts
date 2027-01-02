import { describe, expect, test } from 'vitest';
import { addDays } from '../../../src/shared/periods/dates.ts';
import {
  ONE_TIME_KEY,
  periodOn,
  quarterKey,
  recentLedgerStart,
  type RecurringFrequency,
  rollingKey,
  windowOfKey,
} from '../../../src/shared/periods/periods.ts';

const FREQUENCIES: RecurringFrequency[] = [
  'monthly',
  'quarterly',
  'semi_annual',
  'annual',
  'cardmember_year',
];

test.each<[RecurringFrequency, string, string, string, string, string]>([
  ['monthly', '2027-02-28', '2027-02', '2027-02-01', '2027-02-28', '2027-03-01'],
  ['monthly', '2028-02-29', '2028-02', '2028-02-01', '2028-02-29', '2028-03-01'],
  ['monthly', '2027-12-31', '2027-12', '2027-12-01', '2027-12-31', '2028-01-01'],
  ['quarterly', '2027-01-01', '2027-Q1', '2027-01-01', '2027-03-31', '2027-04-01'],
  ['quarterly', '2027-06-30', '2027-Q2', '2027-04-01', '2027-06-30', '2027-07-01'],
  ['quarterly', '2027-07-01', '2027-Q3', '2027-07-01', '2027-09-30', '2027-10-01'],
  ['quarterly', '2027-12-31', '2027-Q4', '2027-10-01', '2027-12-31', '2028-01-01'],
  ['semi_annual', '2027-06-30', '2027-H1', '2027-01-01', '2027-06-30', '2027-07-01'],
  ['semi_annual', '2027-07-01', '2027-H2', '2027-07-01', '2027-12-31', '2028-01-01'],
  ['annual', '2027-08-15', '2027', '2027-01-01', '2027-12-31', '2028-01-01'],
])('%s on %s is %s', (frequency, date, key, firstDay, lastDay, resetsOn) => {
  expect(periodOn(frequency, date, '2020-05-15')).toEqual({ key, firstDay, lastDay, resetsOn });
});

describe('the cardmember year', () => {
  test.each([
    // renewal, date, key, first day, last day
    ['2024-05-15', '2027-05-14', 'CY2026', '2026-05-15', '2027-05-14'],
    ['2024-05-15', '2027-05-15', 'CY2027', '2027-05-15', '2028-05-14'],
    ['2031-05-15', '2027-05-15', 'CY2027', '2027-05-15', '2028-05-14'],
    ['2024-01-01', '2027-12-31', 'CY2027', '2027-01-01', '2027-12-31'],
    ['2024-12-31', '2027-12-30', 'CY2026', '2026-12-31', '2027-12-30'],
    ['2024-12-31', '2027-12-31', 'CY2027', '2027-12-31', '2028-12-30'],
    ['2024-03-01', '2028-02-29', 'CY2027', '2027-03-01', '2028-02-29'],
    ['2024-01-29', '2027-02-01', 'CY2027', '2027-01-29', '2028-01-28'],
    ['2024-04-30', '2027-04-30', 'CY2027', '2027-04-30', '2028-04-29'],
    // 29 February: the 28th in a common year, and the 29th again in the next leap year.
    ['2024-02-29', '2027-02-27', 'CY2026', '2026-02-28', '2027-02-27'],
    ['2024-02-29', '2027-02-28', 'CY2027', '2027-02-28', '2028-02-28'],
    ['2024-02-29', '2028-02-28', 'CY2027', '2027-02-28', '2028-02-28'],
    ['2024-02-29', '2028-02-29', 'CY2028', '2028-02-29', '2029-02-27'],
  ])('with renewal %s, %s is in %s', (renewal, date, key, firstDay, lastDay) => {
    expect(periodOn('cardmember_year', date, renewal)).toEqual({
      key,
      firstDay,
      lastDay,
      resetsOn: addDays(lastDay, 1),
    });
  });
});

test.each(['2024-02-29', '2024-01-31', '2024-08-30', '2024-07-01'])(
  'with renewal %s, every key names the window it came from, and windows leave no gap',
  (renewal) => {
    for (const frequency of FREQUENCIES) {
      let expected = periodOn(frequency, '2026-12-25', renewal);
      for (let date = '2026-12-25'; date < '2029-04-01'; date = addDays(date, 1)) {
        const period = periodOn(frequency, date, renewal);
        if (date === expected.resetsOn) {
          expect(period.firstDay).toBe(date);
          expect(period.key > expected.key).toBe(true);
          expect(windowOfKey(period.key, renewal)).toEqual(period);
          expected = period;
        }
        expect(period).toEqual(expected);
      }
    }
  },
);

test.each([
  'ONCE',
  'MY2027-05-03',
  '',
  '27',
  '2027-00',
  '2027-13',
  '2027-1',
  '2027-Q0',
  '2027-Q5',
  '2027-H3',
  'CY27',
  'CY2027-01',
  '2027-01-01',
  ' 2027',
  '2027\n',
])('windowOfKey(%j) is null', (key) => {
  expect(windowOfKey(key, '2024-05-15')).toBeNull();
});

test('the other keys', () => {
  expect(rollingKey('2027-05-03')).toBe('MY2027-05-03');
  expect(ONE_TIME_KEY).toBe('ONCE');
  expect(['2027-03-31', '2027-04-01', '2027-09-30', '2027-10-01'].map(quarterKey)).toEqual([
    '2027-Q1',
    '2027-Q2',
    '2027-Q3',
    '2027-Q4',
  ]);
});

test('recentLedgerStart reaches back over every period still open', () => {
  expect(recentLedgerStart('2027-01-01')).toBe('2026-01-01');
  expect(recentLedgerStart('2028-12-31')).toBe('2027-01-01');
  for (const today of ['2027-01-01', '2028-02-28', '2028-12-31']) {
    for (const renewal of ['2024-01-02', '2024-02-29', '2024-12-31']) {
      const { firstDay } = periodOn('cardmember_year', today, renewal);
      expect(firstDay >= recentLedgerStart(today)).toBe(true);
    }
  }
});
