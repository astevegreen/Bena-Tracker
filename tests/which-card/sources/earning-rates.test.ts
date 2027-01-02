import { describe, expect, test } from 'vitest';
import type { CardInstance } from '../../../src/shared/domain/index.ts';
import { rateSwitches } from '../../../src/which-card/rates.ts';
import source from '../../../src/which-card/sources/earning-rates.ts';
import { card, cash, context, dining, JAMIE, rotator, travel } from '../fixture.ts';

type Over = Parameters<typeof context>[0];
const suggest = (over: Over) => source.suggest(context(over));
const lines = (over: Over) =>
  suggest(over).map((s) => `${s.card.label}: ${s.title}${s.outranked ? ' (outranked)' : ''}`);
const line = (over: Over, label: string) => suggest(over).find((s) => s.card.label === label);

const rotating = (over: Partial<CardInstance> = {}) =>
  card('rotator', 'example/rotator', 'Rotating 1', {
    activatedQuarters: { '2030-Q1': true },
    ...over,
  });

describe('earning rates', () => {
  test('carried cards come first, currencies stay apart, beaten cards are marked', () => {
    expect(lines({ categoryIds: ['dining'] })).toEqual([
      'Rotating 1: 2x MLS on dining',
      'Dining 1: 3x PTS on dining',
      'Cash 1: 2% back on everything else',
      'Travel 1: 1x PTS on everything else (outranked)',
    ]);
  });

  test("a card nobody carries doesn't push a carried one out of sight", () => {
    const better = card('better', 'example/dining', 'Dining 2', { carriedBy: [] });
    const plain = card('plain', 'example/travel', 'Travel 2');
    expect(lines({ categoryIds: ['dining'], cards: [plain, better] })).toEqual([
      'Travel 2: 1x PTS on everything else',
      'Dining 2: 3x PTS on dining',
    ]);
  });

  test('another member gets their own cards first', () => {
    expect(lines({ categoryIds: ['dining'], memberId: JAMIE })[0]).toBe(
      'Travel 1: 1x PTS on everything else',
    );
  });

  test('no suggestion puts a dollar value on points', () => {
    for (const s of suggest({ categoryIds: ['dining'] })) {
      expect(s).not.toHaveProperty('valueCents');
      expect(s.currencyId).toBeDefined();
    }
  });

  test('a broader rate applies to a narrower purchase, not the reverse', () => {
    expect(
      line({ categoryIds: ['online-groceries'], cards: [rotating()] }, 'Rotating 1')?.title,
    ).toBe('5x MLS on online groceries');
    expect(line({ categoryIds: ['travel'], cards: [travel] }, 'Travel 1')?.title).toBe(
      '1x PTS on everything else',
    );
  });

  test('a rate with a condition is mentioned, never the headline', () => {
    const found = line({ categoryIds: ['flights'], cards: [travel] }, 'Travel 1');
    expect(found?.title).toBe('5x PTS on flights');
    expect(found?.detail).toBe(
      'Up to $1,000 a year, then 1x · 10x PTS if booked through Example Bank',
    );
    expect(line({ categoryIds: ['hotels'], cards: [travel] }, 'Travel 1')?.detail).toBe(
      'When bought directly · 10x PTS if booked through Example Bank',
    );
  });

  test('a used-up cap skips the rate until the period ends', () => {
    const capped = card('travel', 'example/travel', 'Travel 1', {
      capReached: { flights: { '2030': true } },
    });
    const found = line({ categoryIds: ['flights'], cards: [capped] }, 'Travel 1');
    expect(found?.title).toBe('1x PTS on everything else');
    expect(found?.detail).toContain('Cap of $1,000 a year reached');
    // The next year it counts again.
    expect(
      line({ categoryIds: ['flights'], cards: [capped], today: '2031-01-02' }, 'Travel 1')?.title,
    ).toBe('5x PTS on flights');
  });

  test('a rotating rate counts only once it is switched on', () => {
    expect(line({ categoryIds: ['groceries'], cards: [rotator] }, 'Rotating 1')?.title).toBe(
      '1x MLS on everything else',
    );
    const on = line({ categoryIds: ['groceries'], cards: [rotating()] }, 'Rotating 1');
    expect(on?.title).toBe('5x MLS on groceries');
    expect(on?.rateId).toBe('quarterly');
    expect(on?.detail).toBe(
      'This quarter: Grocery stores and Sample Charity · Up to $1,500 a quarter, then 1x',
    );
  });

  test("the switch is for its quarter, and a quarter's merchant counts", () => {
    // Next quarter isn't switched on.
    expect(
      line({ categoryIds: ['dining'], cards: [rotating()], today: '2030-04-02' }, 'Rotating 1')
        ?.title,
    ).toBe('2x MLS on dining');
    expect(line({ phrase: 'sample charity', cards: [rotating()] }, 'Rotating 1')?.title).toBe(
      '5x MLS on everything else',
    );
  });

  test('categories a member entered replace the announced ones', () => {
    const entered = rotating({ rotatingCategories: { '2030-Q1': ['movies'] } });
    const found = line({ categoryIds: ['movies'], cards: [entered] }, 'Rotating 1');
    expect(found?.title).toBe('5x MLS on movies');
    expect(found?.detail).toContain('This quarter: movies');
    expect(line({ categoryIds: ['groceries'], cards: [entered] }, 'Rotating 1')?.title).toBe(
      '1x MLS on everything else',
    );
  });

  test('a used-up rotating cap is skipped', () => {
    const capped = rotating({ capReached: { quarterly: { '2030-Q1': true } } });
    expect(line({ categoryIds: ['groceries'], cards: [capped] }, 'Rotating 1')?.title).toBe(
      '1x MLS on everything else',
    );
  });

  test('a merchant-only rate applies at the merchant, on the days it runs', () => {
    expect(
      line({ phrase: 'lyft', categoryIds: ['rideshare'], cards: [cash] }, 'Cash 1')?.title,
    ).toBe('5% back on rideshare');
    expect(line({ categoryIds: ['rideshare'], cards: [cash] }, 'Cash 1')?.title).toBe(
      '2% back on everything else',
    );
    expect(
      line(
        { phrase: 'lyft', categoryIds: ['rideshare'], cards: [cash], today: '2030-04-01' },
        'Cash 1',
      )?.title,
    ).toBe('2% back on everything else');
  });

  test('a rate the member picks applies to what they picked, from the day it starts', () => {
    expect(line({ categoryIds: ['dining'], cards: [cash] }, 'Cash 1')?.title).toBe(
      '2% back on everything else',
    );
    const picked = card('cash', 'example/cash', 'Cash 1', {
      chosenCategories: { pick: ['dining'] },
    });
    expect(line({ categoryIds: ['dining'], cards: [picked] }, 'Cash 1')?.title).toBe(
      '3% back on dining',
    );
    expect(line({ categoryIds: ['movies'], cards: [picked] }, 'Cash 1')?.title).toBe(
      '2% back on everything else',
    );
    expect(
      line({ categoryIds: ['movies'], cards: [picked], today: '2030-04-01' }, 'Cash 1')?.title,
    ).toBe('9% back on movies');
  });

  test('a purchase nothing matched gets the rate for everything else', () => {
    expect(lines({ phrase: 'xylophone', cards: [dining] })).toEqual([
      'Dining 1: 1x PTS on everything else',
    ]);
  });
});

describe('rate switches', () => {
  const switches = (over: Over) =>
    rateSwitches(context(over)).map((s) => `${s.card.label} ${s.kind} ${s.periodKey} ${s.on}`);

  test('a quarter to switch on, and its cap only once it is on', () => {
    expect(switches({ categoryIds: ['groceries'], cards: [rotator] })).toEqual([
      'Rotating 1 activation 2030-Q1 false',
    ]);
    expect(switches({ categoryIds: ['groceries'], cards: [rotating()] })).toEqual([
      'Rotating 1 activation 2030-Q1 true',
      'Rotating 1 cap 2030-Q1 false',
    ]);
  });

  test('a cap on a category rate, marked or not', () => {
    const capped = card('travel', 'example/travel', 'Travel 1', {
      capReached: { flights: { '2030': true } },
    });
    expect(switches({ categoryIds: ['flights'], cards: [capped] })).toEqual([
      'Travel 1 cap 2030 true',
    ]);
  });

  test('nothing to switch for another purchase', () => {
    expect(switches({ categoryIds: ['movies'] })).toEqual([]);
  });
});
