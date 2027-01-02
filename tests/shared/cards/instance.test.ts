import { expect, test } from 'vitest';
import { benefitHolders, isFeeWaived, templateIdOn } from '../../../src/shared/cards/instance.ts';
import type { CardInstance } from '../../../src/shared/domain/index.ts';

const card: CardInstance = {
  id: 'card-1',
  templateId: 'example/now',
  label: 'Example',
  cardholderId: 'robin',
  carriedBy: ['robin'],
  isAuthorizedUser: false,
  openDate: '2026-01-10',
  renewalDate: '2031-01-10',
  status: 'open',
};

test('the product on a date follows every product change, in any order', () => {
  const changed: CardInstance = {
    ...card,
    previousTemplates: [
      { templateId: 'example/second', until: '2029-06-30' },
      { templateId: 'example/first', until: '2027-06-30' },
    ],
  };
  expect(templateIdOn(changed, '2026-05-01')).toBe('example/first');
  expect(templateIdOn(changed, '2027-06-30')).toBe('example/first');
  expect(templateIdOn(changed, '2027-07-01')).toBe('example/second');
  expect(templateIdOn(changed, '2029-07-01')).toBe('example/now');
  expect(templateIdOn(card, '2026-05-01')).toBe('example/now');
});

test('a shared benefit has one holder, and a per-person one has each person once', () => {
  expect(benefitHolders({}, card)).toEqual([undefined]);
  expect(benefitHolders({ perCardholder: true }, card)).toEqual(['robin']);
  expect(
    benefitHolders(
      { perCardholder: true },
      { ...card, perCardholderMemberIds: ['robin', 'jamie', 'robin'] },
    ),
  ).toEqual(['robin', 'jamie']);
});

test('a card’s own fee setting wins over the household’s', () => {
  expect(isFeeWaived(card, { feeWaived: true })).toBe(true);
  expect(isFeeWaived({ ...card, feeWaived: false }, { feeWaived: true })).toBe(false);
  expect(isFeeWaived({ ...card, feeWaived: true }, { feeWaived: false })).toBe(true);
});
