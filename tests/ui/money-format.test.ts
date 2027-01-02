import { describe, expect, test } from 'vitest';
import { formatMoney, parseMoney } from '../../src/ui/money-format.ts';

describe('formatMoney', () => {
  test('shows cents only when there are some', () => {
    expect(formatMoney(4200)).toBe('$42');
    expect(formatMoney(4250)).toBe('$42.50');
    expect(formatMoney(120000)).toBe('$1,200');
    expect(formatMoney(5)).toBe('$0.05');
    expect(formatMoney(-4250)).toBe('-$42.50');
    expect(formatMoney(0)).toBe('$0');
  });

  test('rounds or pads on request', () => {
    expect(formatMoney(4250, 'always')).toBe('$43');
    expect(formatMoney(-4250, 'always')).toBe('-$43');
    expect(formatMoney(-49, 'always')).toBe('$0');
    expect(formatMoney(4200, 'never')).toBe('$42.00');
  });
});

describe('parseMoney', () => {
  test.each([
    ['$42', 4200],
    ['42.5', 4250],
    ['1,200', 120000],
    ['$1,234,567.89', 123456789],
    [' 0.1 ', 10],
    ['.07', 7],
    ['42.', 4200],
    ['0', 0],
    ['19.99', 1999],
    ['1.15', 115],
  ])('reads %j', (text, cents) => {
    expect(parseMoney(text)).toBe(cents);
  });

  test.each([
    '',
    ' ',
    '$',
    '.',
    '-5',
    '-$5',
    '$-5',
    '1.234',
    '1,20',
    '12,00.5',
    '1e3',
    'abc',
    '4 2',
    '42$',
    '99999999999999999',
  ])('rejects %j', (text) => {
    expect(parseMoney(text)).toBeNull();
  });
});
