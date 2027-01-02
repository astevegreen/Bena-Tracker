import { expect, test } from 'vitest';
import { whoCarries } from '../../src/which-card/facts.ts';
import { card, JAMIE, ROBIN } from './fixture.ts';

const members = [
  { id: ROBIN, name: 'Robin', order: 0 },
  { id: JAMIE, name: 'Jamie', order: 1 },
  { id: 'alex', name: 'Alex', order: 2 },
];

test.each([
  [[], 'Nobody carries this card'],
  [[JAMIE], 'Jamie carries this card'],
  [[JAMIE, ROBIN], 'Robin and Jamie carry this card'],
  [[ROBIN, JAMIE, 'alex'], 'Robin, Jamie, and Alex carry this card'],
  // Somebody who has left the household since.
  [['gone'], 'Someone else carries this card'],
])('carried by %j', (carriedBy, words) => {
  expect(whoCarries(card('one', 'example/cash', 'Cash 1', { carriedBy }), members)).toBe(words);
});
