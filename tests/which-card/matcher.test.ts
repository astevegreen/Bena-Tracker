import { describe, expect, test } from 'vitest';
import type { CardTemplate, Catalog, SpendCategory } from '../../src/shared/domain/index.ts';
import { answer } from '../../src/which-card/answer.ts';
import { matchPhrase, namesMerchant } from '../../src/which-card/matcher.ts';
import { words } from '../../src/which-card/terms.ts';
import { benefit, cards, catalog, context, offer } from './fixture.ts';

const match = (text: string, over: Partial<Parameters<typeof matchPhrase>[1]> = {}) =>
  matchPhrase(text, { catalog, ...over });

describe('words', () => {
  test('plurals, apostrophes and accents compare', () => {
    expect(words('Movies')).toEqual(words('movie'));
    expect(words('Groceries')).toEqual(words('grocery'));
    expect(words("McDonald's")).toEqual(words('mcdonalds'));
    expect(words('Café')).toEqual(words('cafe'));
    expect(words('sandwiches')).toEqual(words('sandwich'));
  });

  test('a plus that is part of a name is a word of it', () => {
    expect(words('Samplemart+')).toEqual(['samplemart', 'plus']);
    expect(words('Stays + Suites')).toEqual(['stay', 'suite']);
    expect(words('The Example Times')).toEqual(words('example times'));
  });
});

describe('categories', () => {
  test.each([
    ['coffee', ['dining']],
    ['Restaurants near me', ['dining']],
    ["mcdonald's", ['dining']],
    ['flight to Springfield', ['flights']],
    ['movie tickets', ['movies', 'live-entertainment']],
  ])('%s', (text, expected) => {
    expect(match(text).categoryIds).toEqual(expected);
  });

  test('a longer match covers a shorter one inside it', () => {
    expect(match('plane ticket').categoryIds).toEqual(['flights']);
    expect(match('grocery delivery').categoryIds).toEqual(['online-groceries']);
  });

  test('a broader category that a matched one belongs to is left out', () => {
    expect(match('flight for the trip').categoryIds).toEqual(['flights']);
  });

  test('the word being typed matches from its start, once it is three letters', () => {
    expect(match('restau').categoryIds).toEqual(['dining']);
    expect(match('a conc').categoryIds).toEqual(['live-entertainment']);
    expect(match('re').categoryIds).toEqual([]);
  });

  test('a finished word is not also read as the start of a longer one', () => {
    // `ride` is a word of its own, not the start of anything else.
    expect(match('ride').categoryIds).toEqual(['rideshare']);
    expect(match('ride').merchants).toEqual([]);
  });

  test('nothing is found in words the catalog does not have', () => {
    expect(match('xylophone lessons')).toMatchObject({ categoryIds: [], merchants: [], perks: [] });
    expect(match('')).toMatchObject({ phrase: '', categoryIds: [], merchants: [] });
    expect(match('!!!').categoryIds).toEqual([]);
  });
});

describe('merchants, offers, amounts, perks and saved phrases', () => {
  test('a merchant brings the categories its credit applies to', () => {
    expect(match('sample table')).toMatchObject({
      merchants: ['Sample Table'],
      categoryIds: ['dining'],
    });
    expect(match('lyft')).toMatchObject({ merchants: ['Lyft'], categoryIds: ['rideshare'] });
  });

  test('a name with a plus is found by how it is typed, and without it', () => {
    for (const text of ['samplem', 'samplemart', 'samplemart plus', 'Samplemart+']) {
      expect(match(text).merchants).toEqual(['Samplemart+']);
    }
    expect(namesMerchant(catalog, 'samplemart', 'Samplemart+')).toBe(true);
  });

  test('the first whole words of a name find it', () => {
    expect(match('sample').merchants).toContain('Sample Table');
    expect(match('example').merchants).toContain('Example Airlines');
    expect(namesMerchant(catalog, 'example', 'Example Airlines')).toBe(true);
    // Only from the start of the name, and of the phrase.
    expect(match('airlines of note').merchants).toEqual([]);
    expect(match('my sample').merchants).toEqual([]);
  });

  test('a phrase that is a merchant itself means no longer name', () => {
    expect(match('uber')).toMatchObject({ merchants: ['Uber'], categoryIds: ['rideshare'] });
    expect(namesMerchant(catalog, 'uber', 'Uber Eats')).toBe(false);
  });

  test('a name without a category keeps the category that it ends in', () => {
    expect(match('example airline')).toMatchObject({
      merchants: ['Example Airlines'],
      categoryIds: ['flights'],
    });
    // Here the category's word starts the name, and the name is something else.
    expect(match('uber eats')).toMatchObject({ merchants: ['Uber Eats'], categoryIds: [] });
  });

  test("an offer's merchant is known, with the offer's categories", () => {
    const offers = [offer('a', { categoryIds: ['movies'] })];
    expect(match('example outfitters', { offers })).toMatchObject({
      merchants: ['Example Outfitters'],
      categoryIds: ['movies'],
    });
    expect(match('example outf', { offers }).merchants).toEqual(['Example Outfitters']);
  });

  test('a dollar amount is read out of the phrase', () => {
    expect(match('$40 coffee')).toMatchObject({
      phrase: 'coffee',
      amountCents: 4_000,
      categoryIds: ['dining'],
    });
    expect(match('coffee $12.50').amountCents).toBe(1_250);
    expect(match('$1,200 flight').amountCents).toBe(120_000);
    // Without the sign it is part of the name.
    expect(match('7 coffee')).not.toHaveProperty('amountCents');
  });

  test('a perk is found by its name, and lounges by the word', () => {
    expect(match('lounge').perks.map((p) => p.perk.id)).toEqual(['lounge']);
    expect(match('delivery pass').perks.map((p) => p.perk.id)).toEqual(['pass']);
    expect(match('a pass').perks).toEqual([]);
  });

  test('a saved phrase decides the categories', () => {
    const aliases = [
      { id: 'corner bakery', categoryIds: ['dining'], source: 'ai', lastUsedOn: '2030-03-01' },
    ] as const;
    const found = match('$5 Corner  Bakery!', { aliases: [...aliases] as never });
    expect(found.categoryIds).toEqual(['dining']);
    expect(found.alias?.id).toBe('corner bakery');
    expect(match('corner', { aliases: [...aliases] as never }).alias).toBeUndefined();
  });

  test('a saved phrase wins over the words in it', () => {
    const aliases = [
      {
        id: 'coffee house',
        categoryIds: ['groceries'],
        source: 'member' as const,
        lastUsedOn: '2030-03-01',
      },
    ];
    expect(match('coffee house', { aliases }).categoryIds).toEqual(['groceries']);
  });

  test('a saved phrase with a category that is gone falls back to the words', () => {
    const aliases = [
      { id: 'coffee', categoryIds: ['gone'], source: 'ai' as const, lastUsedOn: '2030-03-01' },
    ];
    const found = match('coffee', { aliases });
    expect(found.categoryIds).toEqual(['dining']);
    expect(found.alias).toBeUndefined();
  });
});

/** A catalog of 30 cards and 30 categories, each card with a dozen merchants. */
function fullSizeCatalog(): Catalog {
  const more: SpendCategory[] = Array.from({ length: 20 }, (_, i) => ({
    id: `extra-${i}`,
    name: `Extra ${i}`,
    order: 300 + i,
    keywords: Array.from({ length: 12 }, (__, k) => `keyword${i}x${k} shop`),
  }));
  const names = Object.values(catalog.cards);
  const many: CardTemplate[] = Array.from({ length: 30 }, (_, i) => {
    const from = names[i % names.length] as CardTemplate;
    return {
      ...from,
      id: `full/${i}`,
      benefits: Array.from({ length: 8 }, (__, b) =>
        benefit(`b${b}`, {
          merchants: [`Merchant ${i} ${b}`, `Other Store ${i}x${b}`],
          spendCategoryIds: ['dining'],
        }),
      ),
    };
  });
  return {
    ...catalog,
    categories: { ...catalog.categories, ...Object.fromEntries(more.map((c) => [c.id, c])) },
    cards: Object.fromEntries(many.map((c) => [c.id, c])),
  };
}

const median = (times: number[]) => times.toSorted((a, b) => a - b)[times.length >> 1] ?? 0;

test('matching and ranking stay quick with a full-size catalog', () => {
  const full = fullSizeCatalog();
  const offers = Array.from({ length: 20 }, (_, i) => offer(`o${i}`, { merchant: `Offer ${i}` }));
  const held = Array.from({ length: 30 }, (_, i) => ({
    ...(cards[0] as (typeof cards)[number]),
    id: `held-${i}`,
    templateId: `full/${i}`,
  }));
  const base = { ...context({ cards: held, offers }), catalog: full };
  const phrases = ['coffee', 'merchant 7 3', 'plane tick', 'nothing known here', '$20 offer 4'];

  const matching: number[] = [];
  const ranking: number[] = [];
  // The first round builds the word index, once per catalog.
  for (let round = 0; round < 60; round += 1) {
    for (const text of phrases) {
      let started = performance.now();
      const found = matchPhrase(text, { catalog: full, offers });
      matching.push(performance.now() - started);
      started = performance.now();
      answer({ ...base, query: { phrase: found.phrase, categoryIds: found.categoryIds } });
      ranking.push(performance.now() - started);
    }
  }
  console.info(
    `which-card on 30 cards: match ${median(matching).toFixed(2)} ms, rank ${median(ranking).toFixed(2)} ms (medians)`,
  );
  // Matching is to take under 5 ms; a median leaves a loaded CI machine's pauses out.
  expect(median(matching)).toBeLessThan(5);
  expect(median(ranking)).toBeLessThan(25);
});
