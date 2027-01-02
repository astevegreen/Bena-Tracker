import { describe, expect, test, vi } from 'vitest';
import { answer } from '../../src/which-card/answer.ts';
import { whichCardSources } from '../../src/which-card/registry.ts';
import { defineWhichCardSource } from '../../src/which-card/types.ts';
import { card, context, dining, offer, travel } from './fixture.ts';

describe('the answer', () => {
  test('the sources are found, in their order', () => {
    expect(whichCardSources.map((s) => s.id)).toEqual([
      'open-credits',
      'offers',
      'milestones',
      'earning-rates',
    ]);
  });

  test('credits, then offers, then spend goals, then earning rates', () => {
    const bonus = card('dining', 'example/dining', 'Dining 1', {
      signupBonus: {
        targetCents: 100_000,
        spend: { cents: 0 },
        deadline: '2030-05-01',
        completed: false,
      },
    });
    const keys = answer(
      context({
        categoryIds: ['dining'],
        cards: [bonus, travel],
        offers: [offer('a', { categoryIds: ['dining'] })],
      }),
    ).map((s) => s.key.split(':')[0]);
    expect(keys).toEqual(['credit', 'offer', 'bonus', 'rate', 'rate']);
  });

  test('within a source, carried cards come first, then the larger value', () => {
    const source = defineWhichCardSource({
      id: 'sample',
      order: 10,
      suggest: () => [
        { key: 'away', card: travel, title: 'away', valueCents: 900 },
        { key: 'small', card: dining, title: 'small', valueCents: 100 },
        { key: 'large', card: dining, title: 'large', valueCents: 500 },
      ],
    });
    expect(answer(context(), [source]).map((s) => s.key)).toEqual(['large', 'small', 'away']);
  });

  test('closed cards reach no source', () => {
    const suggest = vi.fn(() => []);
    const closed = card('old', 'example/dining', 'Old', { status: 'closed' });
    answer(context({ cards: [dining, closed] }), [
      defineWhichCardSource({ id: 'sample', order: 10, suggest }),
    ]);
    expect(suggest).toHaveBeenCalledWith(expect.objectContaining({ cards: [dining] }));
  });

  test('a source that fails is left out', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = defineWhichCardSource({
      id: 'broken',
      order: 5,
      suggest: () => {
        throw new Error('made up');
      },
    });
    expect(answer(context({ categoryIds: ['dining'] }), [broken, ...whichCardSources])).not.toEqual(
      [],
    );
    vi.restoreAllMocks();
  });
});
