import { expect, test } from 'vitest';
import { parseFragment } from '../../../src/routes/quick-log/handoff.ts';

test('reads the shop, the amount and the card', () => {
  expect(parseFragment('#merchant=Corner%20Market&amount=%2412.50&card=Blue+card')).toEqual({
    merchant: 'Corner Market',
    amountCents: 1_250,
    card: 'Blue card',
  });
});

test.each([
  ['12.5', 1_250],
  ['1,234.56', 123_456],
  ['USD 7', 700],
  ['US$7.05', 705],
  ['9 USD', 900],
])('takes the amount %s', (amount, cents) => {
  expect(parseFragment(`#amount=${encodeURIComponent(amount)}`)?.amountCents).toBe(cents);
});

test.each(['-5', '0', '12.345', '1e9', 'NaN', '€5', '99999999999', ''])(
  'leaves out the amount %s',
  (amount) => {
    expect(
      parseFragment(`#merchant=Shop&amount=${encodeURIComponent(amount)}`)?.amountCents,
    ).toBeUndefined();
  },
);

test('a fragment that brings nothing is nothing', () => {
  for (const hash of ['', '#', '#merchant=&amount=&card=', '#other=1', '#%%%']) {
    expect(parseFragment(hash)).toBeNull();
  }
});

test('names are one line of limited length, without control or direction marks', () => {
  const hostile = `Shop\n\u0000\u202ename ${'x'.repeat(5_000)}`;
  const found = parseFragment(`#merchant=${encodeURIComponent(hostile)}`);
  expect(found?.merchant.startsWith('Shop name x')).toBe(true);
  expect(found?.merchant).toHaveLength(200);
});
