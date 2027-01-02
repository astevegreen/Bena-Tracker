import { describe, expect, test } from 'vitest';
import source from '../../../src/which-card/sources/open-credits.ts';
import { claim } from '../../data/fixture.ts';
import { card, context, dining } from '../fixture.ts';

const titles = (over: Parameters<typeof context>[0]) =>
  source.suggest(context(over)).map((s) => `${s.card.label}: ${s.title}`);

const spent = (cents: number) =>
  claim({
    eventId: `spent-${cents}`,
    cardInstanceId: 'dining',
    benefitId: 'dining-credit',
    amountCents: cents,
  });

describe('open credits', () => {
  test('a credit shows what is left and when it resets', () => {
    expect(titles({ categoryIds: ['dining'], claims: [spent(1_000)] })).toEqual([
      'Dining 1: $15 credit, resets 1 April',
    ]);
  });

  test('it says where the credit applies, and carries the state to log', () => {
    const [found] = source.suggest(context({ categoryIds: ['dining'] }));
    expect(found?.detail).toBe('Dining credit · at Example Eats or Sample Table');
    expect(found?.valueCents).toBe(2_500);
    expect(found?.benefit?.benefit.id).toBe('dining-credit');
  });

  test('a credit that is used up for the period is gone', () => {
    expect(titles({ categoryIds: ['dining'], claims: [spent(2_500)] })).toEqual([]);
  });

  test('the merchant alone is enough', () => {
    expect(titles({ phrase: 'example stays' })).toEqual(['Travel 1: $300 credit, resets 1 July']);
  });

  test('a broad purchase does not bring a narrow credit', () => {
    expect(titles({ categoryIds: ['travel'] })).toEqual([]);
    expect(titles({ categoryIds: ['hotels'] })).toEqual(['Travel 1: $300 credit, resets 1 July']);
  });

  test('a locked benefit, a closed card and another purchase bring nothing', () => {
    expect(titles({ categoryIds: ['movies'] })).toEqual([]);
    const closed = card('dining', 'example/dining', 'Dining 1', { status: 'closed' });
    expect(titles({ categoryIds: ['dining'], cards: [closed] })).toEqual([]);
    expect(titles({ categoryIds: ['dining'], cards: [dining] })).toHaveLength(1);
  });
});
