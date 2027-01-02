// The ranking over the real rules, with the phrases people would type, and naming a card.
import { describe, expect, test } from 'vitest';
import { catalogFiles } from '../../../src/catalog/data.ts';
import { assembleCatalog } from '../../../src/shared/catalog/files.ts';
import { cardInPhrase, rankRules } from '../../../src/widgets/perks_directory/coverage.ts';
import { heldCards } from '../../../src/widgets/perks_directory/perks.ts';
import { card } from './fixture.ts';

const real = assembleCatalog(catalogFiles);
const rules = Object.values(real.protections);
const first = (phrase: string) => rankRules(phrase, rules)[0]?.ruleId;

test.each([
  ['flight delayed 7 hours', 'trip-delay'],
  ['my bags are late', 'baggage-delay'],
  ['the airline lost my suitcase', 'lost-baggage'],
  ['I cracked my phone screen', 'cell-phone'],
  ['rental car got scratched', 'auto-rental-cdw'],
  ['my new laptop was stolen', 'purchase-protection'],
  ['flat tire on the highway', 'roadside-assistance'],
  ['had to cancel our trip', 'trip-cancellation'],
  ['store won’t take it back', 'return-protection'],
  ['price dropped after I bought it', 'price-protection'],
  ['dishwasher stopped working after the warranty', 'extended-warranty'],
  ['got sick while traveling abroad', 'emergency-medical'],
  ['washing machine broke', 'extended-warranty'],
  ['my fridge died', 'extended-warranty'],
  ['broken dryer', 'extended-warranty'],
  ['TV stopped working', 'extended-warranty'],
  ['someone stole my TV', 'purchase-protection'],
  // Nothing says what it was, so the covers for anything bought come before those for a phone, a car or bags.
  ['it broke', 'extended-warranty'],
  ['it was damaged', 'extended-warranty'],
  ['broken phone', 'cell-phone'],
  ['phone and washing machine stolen', 'cell-phone'],
  ['rental car damaged', 'auto-rental-cdw'],
  ['suitcase with my laptop was lost', 'lost-baggage'],
  ['lost my camera', 'lost-baggage'],
  ['my bag is missing', 'lost-baggage'],
  ['missed my connection', 'trip-delay'],
])('%s', (phrase, ruleId) => {
  expect(first(phrase)).toBe(ruleId);
});

test('on a tie, covers for a phone, a car or bags come last', () => {
  const order = rankRules('it broke', rules).map(({ ruleId }) => ruleId);
  expect(order.slice(0, 2)).toEqual(['extended-warranty', 'purchase-protection']);
  expect(order).toEqual(expect.arrayContaining(['auto-rental-cdw', 'cell-phone', 'lost-baggage']));
});

test('words that match no rule give an empty list', () => {
  expect(rankRules('purple giraffe', rules)).toEqual([]);
  expect(rankRules('the 7', rules)).toEqual([]);
});

describe('cardInPhrase', () => {
  const held = heldCards(
    real,
    [
      card('plat', { templateId: 'amex/platinum', label: 'AMEX 1' }),
      card('gold', { templateId: 'amex/gold', label: 'AMEX 2' }),
      card('flex', { templateId: 'chase/freedom-flex', label: 'CHASE 1' }),
      card('flex2', { templateId: 'chase/freedom-flex', label: 'CHASE 3' }),
    ],
    '2030-03-15',
  );
  const named = (phrase: string) => cardInPhrase(phrase, held, rules);

  test('by label, leaving the rest of the phrase', () => {
    expect(named('chase 3 broken phone')).toMatchObject({
      held: [{ card: { id: 'flex2' } }],
      rest: 'broken phone',
    });
  });

  test('by one telling word of the product', () => {
    expect(named('platinum flight delayed')?.held.map(({ card: { id } }) => id)).toEqual(['plat']);
  });

  test('two cards of one product are both named', () => {
    expect(named('freedom flex theft')?.held.map(({ card: { id } }) => id)).toEqual([
      'flex',
      'flex2',
    ]);
  });

  test('not by words that fit different cards, or say what happened', () => {
    expect(named('american express purchase')).toBeUndefined();
    expect(named('broken phone')).toBeUndefined();
    expect(named('flight delayed 1 hour')).toBeUndefined();
  });
});
