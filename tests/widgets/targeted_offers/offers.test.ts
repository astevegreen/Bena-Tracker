import { describe, expect, test } from 'vitest';
import type { TargetedOffer } from '../../../src/shared/domain/index.ts';
import {
  checkDraft,
  detailsOf,
  draftOf,
  patchOf,
  rewardText,
  sortIntoPiles,
  type Draft,
} from '../../../src/widgets/targeted_offers/offers.ts';
import { fixtureHousehold, TODAY } from '../../data/fixture.ts';

const offer = (id: string, over: Partial<TargetedOffer> = {}): TargetedOffer => ({
  id,
  cardInstanceId: 'card-1',
  merchant: 'Example Books',
  minSpendCents: 5_000,
  rewardCents: 1_000,
  expiresOn: '2030-05-01',
  status: 'added',
  ...over,
});

const ids = (offers: TargetedOffer[]) => offers.map((one) => one.id);

describe('the piles', () => {
  const offers = [
    offer('later', { expiresOn: '2030-06-01' }),
    offer('last-day', { expiresOn: TODAY }),
    offer('day-after', { expiresOn: '2030-03-14' }),
    offer('long-gone', { expiresOn: '2030-01-01' }),
    offer('used', { status: 'redeemed', redeemedOn: '2030-03-01', expiresOn: '2030-03-02' }),
  ];

  test('active ones are soonest first, and the last day still counts', () => {
    expect(ids(sortIntoPiles(offers, TODAY).active)).toEqual(['last-day', 'later']);
  });

  test('the day after, an unredeemed one has expired, latest first', () => {
    expect(ids(sortIntoPiles(offers, TODAY).expired)).toEqual(['day-after', 'long-gone']);
    expect(ids(sortIntoPiles(offers, '2030-03-16').expired)).toEqual([
      'last-day',
      'day-after',
      'long-gone',
    ]);
  });

  test('a redeemed one stays redeemed after its last day', () => {
    expect(ids(sortIntoPiles(offers, TODAY).redeemed)).toEqual(['used']);
  });
});

test('the reward names what must be spent, if anything', () => {
  expect(rewardText(offer('a'))).toBe('$10 back on $50 or more');
  expect(rewardText(offer('a', { minSpendCents: 0 }))).toBe('$10 back on any amount');
});

const { cards } = fixtureHousehold();

const filled: Draft = {
  merchant: ' Sample Cinema ',
  minSpend: '',
  reward: '12.50',
  expiresOn: '2030-04-01',
  cardInstanceId: 'card-2',
  categoryIds: [],
  notes: '  ',
};

describe('the draft', () => {
  test('a new one fills in the card only when there is one to pick', () => {
    expect(draftOf(undefined, cards).cardInstanceId).toBe('');
    expect(draftOf(undefined, cards.slice(0, 1)).cardInstanceId).toBe('card-1');
    const closed = cards.map((card, i) =>
      i === 0 ? { ...card, status: 'closed' as const } : card,
    );
    expect(draftOf(undefined, closed).cardInstanceId).toBe('card-2');
  });

  test('an offer comes back as it was saved', () => {
    const saved = offer('a', { minSpendCents: 0, categoryIds: ['dining'], notes: 'Once' });
    const draft = draftOf(saved, cards);
    expect(draft).toMatchObject({ minSpend: '', reward: '10' });
    const { id: _id, status: _status, ...details } = saved;
    expect(detailsOf(draft)).toEqual(details);
  });

  test('empty optional fields are left out, and no minimum is 0', () => {
    expect(detailsOf(filled)).toEqual({
      merchant: 'Sample Cinema',
      minSpendCents: 0,
      rewardCents: 1_250,
      expiresOn: '2030-04-01',
      cardInstanceId: 'card-2',
    });
    expect(checkDraft(filled, TODAY)).toEqual({});
  });

  test('what is missing is named', () => {
    expect(Object.keys(checkDraft(draftOf(undefined, cards)))).toEqual([
      'merchant',
      'reward',
      'expiresOn',
      'cardInstanceId',
    ]);
  });

  test('it stops at the store’s limits', () => {
    const errors = checkDraft({
      ...filled,
      merchant: 'a'.repeat(201),
      minSpend: '10,000,001',
      reward: '10,000,000.01',
      categoryIds: Array.from({ length: 51 }, (_, i) => `c${i}`),
      notes: 'a'.repeat(4_001),
    });
    expect(errors).toMatchObject({
      merchant: 'Keep this to 200 characters or fewer.',
      minSpend: 'Enter $10,000,000 or less.',
      reward: 'Enter $10,000,000 or less.',
      categoryIds: 'Pick 50 categories or fewer.',
      notes: 'Keep this to 4,000 characters or fewer.',
    });
    expect(
      checkDraft({
        ...filled,
        merchant: 'a'.repeat(200),
        reward: '10,000,000',
        notes: 'a'.repeat(4_000),
      }),
    ).toEqual({});
  });

  test('a reward of nothing and an amount that is none are refused', () => {
    expect(checkDraft({ ...filled, reward: '0' }).reward).toBeDefined();
    expect(checkDraft({ ...filled, minSpend: 'lots' }).minSpend).toBeDefined();
  });

  test('a new offer can’t end before today, but an old one can be corrected', () => {
    const past = { ...filled, expiresOn: '2030-03-14' };
    expect(checkDraft(past, TODAY).expiresOn).toBe('This day has passed.');
    expect(checkDraft(past)).toEqual({});
    expect(checkDraft({ ...filled, expiresOn: TODAY }, TODAY)).toEqual({});
  });
});

describe('the patch', () => {
  const opened = draftOf(
    offer('a', { categoryIds: ['dining', 'gas'], notes: 'Once' }),
    fixtureHousehold().cards,
  );

  test('only what changed', () => {
    expect(patchOf(opened, opened)).toEqual({});
    expect(patchOf(opened, { ...opened, reward: '15' })).toEqual({ rewardCents: 1_500 });
    expect(patchOf(opened, { ...opened, categoryIds: ['gas', 'dining'] })).toEqual({});
  });

  test('an emptied field is cleared with null, and no minimum is 0', () => {
    expect(patchOf(opened, { ...opened, notes: '', categoryIds: [], minSpend: '' })).toEqual({
      notes: null,
      categoryIds: null,
      minSpendCents: 0,
    });
  });
});
