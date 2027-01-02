import { describe, expect, test } from 'vitest';
import type { CardInstance } from '../../../src/shared/domain/index.ts';
import source from '../../../src/which-card/sources/milestones.ts';
import { card, context } from '../fixture.ts';

const bonus = (over: Partial<NonNullable<CardInstance['signupBonus']>> = {}): CardInstance =>
  card('dining', 'example/dining', 'Dining 1', {
    signupBonus: {
      targetCents: 400_000,
      spend: { cents: 100_000 },
      deadline: '2030-04-10',
      completed: false,
      ...over,
    },
  });

const suggest = (cards: CardInstance[]) => source.suggest(context({ cards }));

describe('sign-up bonuses and spend thresholds', () => {
  test('an open bonus says what is left, by when, and how current the total is', () => {
    const [found] = suggest([
      bonus({ spend: { cents: 100_000, asOf: '2030-03-01' }, reward: '10,000 points' }),
    ]);
    expect(found?.title).toBe('Sign-up bonus: $3,000 to go by 10 April');
    expect(found?.detail).toBe('$1,000 of $4,000 as of 1 March · 10,000 points');
  });

  test('a total without a statement says so', () => {
    expect(suggest([bonus()])[0]?.detail).toBe('$1,000 of $4,000 logged so far');
  });

  test.each([
    ['completed', { completed: true }],
    ['past its deadline', { deadline: '2030-03-14' }],
    ['already reached', { spend: { cents: 400_000 } }],
  ])('a bonus that is %s is left out', (_, over) => {
    expect(suggest([bonus(over)])).toEqual([]);
  });

  test('the nearest deadline comes first', () => {
    const later = { ...bonus({ deadline: '2030-06-01' }), id: 'later', label: 'Later' };
    expect(suggest([later, bonus()]).map((s) => s.card.label)).toEqual(['Dining 1', 'Later']);
  });

  test('a locked benefit counts toward its threshold', () => {
    const cash = card('cash', 'example/cash', 'Cash 1', {
      spendByPeriod: { '2030': { cents: 250_000 } },
    });
    const [found] = suggest([cash]);
    expect(found?.title).toBe('$7,500 to go by 31 December to unlock Companion night');
    expect(found?.detail).toBe('$2,500 of $10,000 logged so far');
    expect(found).not.toHaveProperty('benefit');
  });

  test('a threshold that is met says nothing', () => {
    const cash = card('cash', 'example/cash', 'Cash 1', {
      spendByPeriod: { '2030': { cents: 1_000_000 } },
    });
    expect(suggest([cash])).toEqual([]);
  });
});
