import { describe, expect, test } from 'vitest';
import source from '../../../src/which-card/sources/offers.ts';
import { context, offer } from '../fixture.ts';

const ids = (over: Parameters<typeof context>[0]) =>
  source.suggest(context(over)).map((s) => s.offer?.id);

describe('offers', () => {
  test('an offer shows when its merchant is typed', () => {
    const [found] = source.suggest(context({ phrase: 'example outfitters', offers: [offer('a')] }));
    expect(found).toMatchObject({
      title: '$20 back at Example Outfitters on $100 or more',
      detail: 'Offer, ends 1 April',
      valueCents: 2_000,
    });
    expect(found?.card.label).toBe('Travel 1');
  });

  test('an offer without a minimum says none', () => {
    const [found] = source.suggest(
      context({ phrase: 'example outf', offers: [offer('a', { minSpendCents: 0 })] }),
    );
    expect(found?.title).toBe('$20 back at Example Outfitters');
  });

  test('an offer shows for its category, and a named one comes first', () => {
    const offers = [
      offer('by-category', { merchant: 'Sample Cinema', categoryIds: ['movies'] }),
      offer('named', { expiresOn: '2030-05-01' }),
    ];
    expect(ids({ phrase: 'example outfitters', categoryIds: ['movies'], offers })).toEqual([
      'named',
      'by-category',
    ]);
    expect(ids({ categoryIds: ['movies'], offers })).toEqual(['by-category']);
    expect(ids({ categoryIds: ['dining'], offers })).toEqual([]);
  });

  test('redeemed and expired offers, and offers of cards that are gone, are left out', () => {
    const offers = [
      offer('redeemed', { status: 'redeemed' }),
      offer('expired', { expiresOn: '2030-03-14' }),
      offer('last-day', { expiresOn: '2030-03-15' }),
      offer('no-card', { cardInstanceId: 'gone' }),
    ];
    expect(ids({ phrase: 'example outfitters', offers })).toEqual(['last-day']);
  });
});
