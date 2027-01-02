import { describe, expect, test } from 'vitest';
import {
  addDays,
  addMonths,
  addYears,
  dateInZone,
  daysBetween,
  isIsoDate,
  startOfDayInZone,
} from '../../../src/shared/periods/dates.ts';

const HOUR = 3_600_000;

describe('dateInZone', () => {
  test.each([
    ['2027-01-01T09:59:59.999Z', 'Pacific/Kiritimati', '2027-01-01'],
    ['2026-12-31T09:59:59.999Z', 'Pacific/Kiritimati', '2026-12-31'],
    ['2026-12-31T10:00:00.000Z', 'Pacific/Kiritimati', '2027-01-01'],
    ['2027-01-01T10:59:59.999Z', 'Pacific/Pago_Pago', '2026-12-31'],
    ['2027-01-01T11:00:00.000Z', 'Pacific/Pago_Pago', '2027-01-01'],
    ['2027-02-28T18:29:59.000Z', 'Asia/Kolkata', '2027-02-28'],
    ['2027-02-28T18:30:00.000Z', 'Asia/Kolkata', '2027-03-01'],
    ['2028-02-28T18:15:00.000Z', 'Asia/Kathmandu', '2028-02-29'],
    ['2027-07-01T03:59:59.000Z', 'America/New_York', '2027-06-30'],
    ['2027-12-01T04:59:59.000Z', 'America/New_York', '2027-11-30'],
    ['2027-07-01T00:30:00+02:00', 'UTC', '2027-06-30'],
  ])('%s in %s is %s', (instant, zone, day) => {
    expect(dateInZone(instant, zone)).toBe(day);
    expect(dateInZone(new Date(instant), zone)).toBe(day);
  });

  test.each([
    ['2027-01-01T00:00:00Z', 'Not/AZone'],
    ['2027-01-01T00:00:00Z', ''],
    ['nonsense', 'UTC'],
    ['2027-13-01T00:00:00Z', 'UTC'],
    // Without an offset the answer would depend on the machine.
    ['2027-01-01T00:00:00', 'UTC'],
    ['2027-01-01', 'UTC'],
  ])('refuses %s in "%s"', (instant, zone) => {
    expect(() => dateInZone(instant, zone)).toThrow(RangeError);
  });

  test('refuses an invalid Date', () => {
    expect(() => dateInZone(new Date(NaN), 'UTC')).toThrow(RangeError);
  });
});

describe('startOfDayInZone', () => {
  test.each([
    ['2027-01-01', 'UTC', '2027-01-01T00:00:00.000Z'],
    ['2027-01-01', 'Pacific/Kiritimati', '2026-12-31T10:00:00.000Z'],
    ['2027-01-01', 'Pacific/Pago_Pago', '2027-01-01T11:00:00.000Z'],
    ['2028-02-29', 'Asia/Kolkata', '2028-02-28T18:30:00.000Z'],
    ['2027-06-01', 'Asia/Kathmandu', '2027-05-31T18:15:00.000Z'],
    // The day the clocks change, and the day after.
    ['2027-03-14', 'America/New_York', '2027-03-14T05:00:00.000Z'],
    ['2027-03-15', 'America/New_York', '2027-03-15T04:00:00.000Z'],
    ['2027-11-07', 'America/New_York', '2027-11-07T04:00:00.000Z'],
    ['2027-11-08', 'America/New_York', '2027-11-08T05:00:00.000Z'],
    // Midnight is skipped: the day begins at 01:00.
    ['2018-11-04', 'America/Sao_Paulo', '2018-11-04T03:00:00.000Z'],
    ['2022-03-27', 'Asia/Beirut', '2022-03-26T22:00:00.000Z'],
    // At midnight the clocks go back to 23:00 of the day before.
    ['2018-02-18', 'America/Sao_Paulo', '2018-02-18T03:00:00.000Z'],
    // Midnight happens twice: at 01:00 back to 00:00, and at 00:01 back to 23:01.
    ['2018-11-04', 'America/Havana', '2018-11-04T04:00:00.000Z'],
    ['2010-11-07', 'America/St_Johns', '2010-11-07T02:30:00.000Z'],
    // Samoa had no 30 December 2011: the answer is when the next day began.
    ['2011-12-30', 'Pacific/Apia', '2011-12-30T10:00:00.000Z'],
  ])('%s in %s begins at %s', (day, zone, instant) => {
    expect(startOfDayInZone(day, zone).toISOString()).toBe(instant);
  });

  test.each([
    ['America/New_York', '2027-01-01'],
    ['America/Sao_Paulo', '2018-01-01'],
    ['Asia/Beirut', '2022-01-01'],
    ['Australia/Lord_Howe', '2027-01-01'],
    ['Pacific/Chatham', '2027-01-01'],
  ])('every day of a year in %s begins at its first instant', (zone, newYear) => {
    const lengths = new Set<number>();
    for (let i = 0; i < 365; i += 1) {
      const day = addDays(newYear, i);
      const start = startOfDayInZone(day, zone).getTime();
      const next = startOfDayInZone(addDays(day, 1), zone).getTime();
      expect(dateInZone(new Date(start), zone)).toBe(day);
      expect(dateInZone(new Date(start - 1), zone)).toBe(addDays(day, -1));
      expect(dateInZone(new Date(next - 1), zone)).toBe(day);
      lengths.add((next - start) / HOUR);
    }
    const change = zone === 'Australia/Lord_Howe' ? 0.5 : 1;
    expect([...lengths].toSorted((a, b) => a - b)).toEqual([24 - change, 24, 24 + change]);
  });

  test('refuses what is not a day or a zone', () => {
    expect(() => startOfDayInZone('2027-02-29', 'UTC')).toThrow(RangeError);
    expect(() => startOfDayInZone('2027-02-28', 'Not/AZone')).toThrow(RangeError);
  });
});

test.each([
  ['2027-02-28', true],
  ['2028-02-29', true],
  ['2000-02-29', true],
  ['2027-12-31', true],
  ['2027-02-29', false],
  ['2100-02-29', false],
  ['2027-04-31', false],
  ['2027-00-10', false],
  ['2027-13-01', false],
  ['2027-01-00', false],
  ['2027-1-1', false],
  ['2027-01-01T00:00:00Z', false],
  ['2027-01-01\n', false],
  ['', false],
])('isIsoDate(%j) is %s', (value, expected) => {
  expect(isIsoDate(value)).toBe(expected);
});

describe('arithmetic', () => {
  test.each([
    ['2027-12-31', 1, '2028-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2027-02-28', 1, '2027-03-01'],
    ['2027-03-01', -1, '2027-02-28'],
    ['2027-03-14', 0, '2027-03-14'],
    ['2027-01-01', 365, '2028-01-01'],
    ['2028-01-01', -366, '2026-12-31'],
  ])('%s and %i days is %s', (from, days, to) => {
    expect(addDays(from, days)).toBe(to);
    expect(daysBetween(from, to)).toBe(days);
  });

  test.each([
    ['2027-01-31', 1, '2027-02-28'],
    ['2028-01-31', 1, '2028-02-29'],
    ['2027-01-30', 1, '2027-02-28'],
    ['2027-03-31', 1, '2027-04-30'],
    ['2027-12-31', 2, '2028-02-29'],
    ['2027-03-31', -1, '2027-02-28'],
    ['2027-01-15', -1, '2026-12-15'],
    ['2027-05-31', 12, '2028-05-31'],
    ['2027-05-31', 0, '2027-05-31'],
  ])('%s and %i months is %s', (from, months, to) => {
    expect(addMonths(from, months)).toBe(to);
  });

  test.each([
    ['2028-02-29', 1, '2029-02-28'],
    ['2028-02-29', 4, '2032-02-29'],
    ['2028-02-29', -1, '2027-02-28'],
    ['2027-02-28', 1, '2028-02-28'],
    ['2027-05-03', 4, '2031-05-03'],
  ])('%s and %i years is %s', (from, years, to) => {
    expect(addYears(from, years)).toBe(to);
  });

  test('refuses a day that does not exist', () => {
    expect(() => addDays('2027-02-30', 1)).toThrow(RangeError);
    expect(() => addMonths('soon', 1)).toThrow(RangeError);
    expect(() => daysBetween('2027-01-01', '2027-02-30')).toThrow(RangeError);
  });
});
