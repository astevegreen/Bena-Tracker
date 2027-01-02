import { expect, test } from 'vitest';
import type { Enrollment } from '../../../src/shared/domain/index.ts';
import {
  findEnrollments,
  loyaltyByPerson,
  newEnrollment,
} from '../../../src/widgets/perks_directory/enrollment.ts';
import { heldCards } from '../../../src/widgets/perks_directory/perks.ts';
import { card, catalog, household, JAMIE, ROBIN } from './fixture.ts';

const record = (id: string, over: Partial<Enrollment> = {}): Enrollment => ({
  id,
  memberId: ROBIN,
  cardInstanceId: 'card-a',
  kind: 'perk',
  targetId: 'lounge-pass',
  state: 'needs_enrollment',
  ...over,
});

const key = {
  memberId: ROBIN,
  kind: 'perk',
  targetId: 'lounge-pass',
  cardIds: ['card-a'],
} as const;

test('a perk is found by person, card, kind and target', () => {
  const records = [
    record('other-person', { memberId: JAMIE }),
    record('other-card', { cardInstanceId: 'card-b' }),
    record('other-kind', { kind: 'benefit' }),
    record('other-target', { targetId: 'early-tables' }),
    record('the-one'),
  ];
  expect(findEnrollments(records, key).map((one) => one.id)).toEqual(['the-one']);
});

test('one loyalty membership covers any card or none, enrolled first', () => {
  const records = [
    record('needs', { kind: 'loyalty', targetId: 'pretend-hotels' }),
    record('joined', {
      kind: 'loyalty',
      targetId: 'pretend-hotels',
      cardInstanceId: 'card-gone',
      state: 'enrolled',
    }),
  ];
  const found = findEnrollments(records, { ...key, kind: 'loyalty', targetId: 'pretend-hotels' });
  expect(found.map((one) => one.id)).toEqual(['joined', 'needs']);
});

test('a new record names the first card, or none', () => {
  expect(newEnrollment(key, { state: 'enrolled' }).cardInstanceId).toBe('card-a');
  expect(newEnrollment({ ...key, cardIds: [] }, { state: 'enrolled' })).not.toHaveProperty(
    'cardInstanceId',
  );
});

const people = (records: Enrollment[], cards = household().cards) =>
  loyaltyByPerson(catalog, household().members, heldCards(catalog, cards, '2030-03-15'), records);

const programs = (result: ReturnType<typeof people>, at: number) =>
  result[at]?.memberships.map((one) => one.program.id);

test('each person has the programmes of their own cards', () => {
  const result = people([]);
  expect(programs(result, 0)).toEqual(['pretend-hotels']);
  expect(result[1]?.memberships[0]?.from.map((one) => one.status.tier)).toEqual(['Silver']);
});

test('one programme from two cards is listed once', () => {
  const cards = [card('one'), card('two', { templateId: 'example/daily', label: 'Card B' })];
  const result = people([], cards);
  expect(result[0]?.memberships).toHaveLength(1);
  expect(result[0]?.memberships[0]?.key.cardIds).toEqual(['one', 'two']);
});

test('a programme recorded without a card, or with a card that is gone, stays listed', () => {
  const air = (over: Partial<Enrollment>) =>
    record('air', { kind: 'loyalty', targetId: 'sample-air', ...over });
  const without = air({ state: 'enrolled' });
  delete without.cardInstanceId;
  expect(programs(people([without]), 0)).toEqual(['pretend-hotels', 'sample-air']);
  const gone = people([air({ cardInstanceId: 'gone' })]);
  expect(programs(gone, 0)).toEqual(['pretend-hotels', 'sample-air']);
});
