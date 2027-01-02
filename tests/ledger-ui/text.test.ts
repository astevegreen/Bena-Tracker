import { expect, test } from 'vitest';
import { amountText, periodText, resetText } from '../../src/ledger-ui/text.ts';
import { foldLedger } from '../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../src/shared/ledger/states.ts';
import type { BenefitDefinition, ClaimEvent } from '../../src/shared/domain/index.ts';
import { benefit, card, catalogOf, claim, template } from '../shared/ledger/fixtures.ts';

const stateOf = (over: Partial<BenefitDefinition>, claims: ClaimEvent[] = []) => {
  const [state] = benefitStates({
    cards: [card()],
    catalog: catalogOf(template([benefit(over)])),
    ledger: foldLedger(claims),
    today: '2027-03-15',
  });
  if (!state) throw new Error('No state');
  return state;
};

test('what is used, pending and left', () => {
  const posted = claim('a');
  const pending = claim('b', { status: 'pending' });
  expect(amountText(stateOf({}))).toBe('$10 available');
  expect(amountText(stateOf({}, [posted]))).toBe('$6 of $10 left');
  expect(amountText(stateOf({}, [posted, pending]))).toBe('$2 of $10 left · $4 pending');
  expect(amountText(stateOf({ valueCents: 800 }, [posted, pending]))).toBe('$4 used · $4 pending');
  expect(amountText(stateOf({ valueCents: 400 }, [posted]))).toBe('$4 used');
  expect(amountText(stateOf({ valueCents: null }, [pending]))).toBe('Pending');
});

test('a month that is worth nothing says so', () => {
  expect(amountText(stateOf({ monthlyValueCents: { 3: 0 } }))).toBe('Nothing this time');
});

test('when it resets, or ends', () => {
  expect(resetText(stateOf({}))).toBe('Resets Apr 1');
  expect(resetText(stateOf({ frequency: 'annual' }))).toBe('Resets Jan 1, 2028');
  expect(resetText(stateOf({ effectiveTo: '2027-03-20' }))).toBe('Ends Mar 20');
  expect(resetText(stateOf({ frequency: 'one_time' }))).toBe('One time');
});

test.each([
  ['2030-03', 'March 2030'],
  ['2030-Q1', 'Jan – Mar 2030'],
  ['2030-H2', 'Jul – Dec 2030'],
  ['2030', '2030'],
  ['CY2030', 'Card year from May 15, 2030'],
  ['MY2027-05-03', 'From May 3, 2027'],
  ['ONCE', 'One time'],
])('the period %s is called %s', (key, name) => {
  expect(periodText(key, '2024-05-15')).toBe(name);
});
