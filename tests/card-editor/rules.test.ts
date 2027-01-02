import { describe, expect, test } from 'vitest';
import {
  checkDetails,
  detailsOfCard,
  detailsPatch,
  holdsCardDigits,
  holdsCardNumber,
  merged,
  newCard,
  newDetails,
} from '../../src/card-editor/details.ts';
import {
  changeDayError,
  changePatch,
  closeDayError,
  hasHistory,
  undoChangePatch,
} from '../../src/card-editor/lifecycle.ts';
import type { CardInstance } from '../../src/shared/domain/index.ts';
import { CARD, fixtureHousehold, JAMIE, PLAIN_CARD, ROBIN, TODAY } from '../data/fixture.ts';

const [card, plain] = fixtureHousehold().cards as [CardInstance, CardInstance];
const members = fixtureHousehold().members;

test.each([
  ['CHASE 1', false],
  ['AMEX 12', false],
  ['x1234', true],
  ['4111 1111', true],
  ['12-34', true],
])('a label %s with digits from a card', (label, refused) => {
  expect(holdsCardDigits(label)).toBe(refused);
});

test.each([
  ['Renews 2030-03-01', false],
  ['Call 555 0100', false],
  ['4111 1111 1111 1111', true],
  ['3782-822463-10005', true],
])('notes %s', (notes, refused) => {
  expect(holdsCardNumber(notes)).toBe(refused);
});

test('a new card renews a year after a leap day opening, on the 28th', () => {
  const draft = newDetails(members, TODAY, { openDate: '2028-02-29', templateId: 'x/y' });
  expect(draft.renewalDate).toBe('2029-02-28');
  expect(newCard('id', { ...draft, label: 'A 1' })).toMatchObject({
    cardholderId: ROBIN,
    carriedBy: [ROBIN],
  });
});

describe('per-person lists', () => {
  const explicit = { ...card, perCardholderMemberIds: [ROBIN, JAMIE] };

  test('the holder is not offered as another', () => {
    expect(detailsOfCard(explicit).others).toEqual([JAMIE]);
    expect(merged(detailsOfCard(explicit), { cardholderId: JAMIE }).others).toEqual([]);
  });

  test('a list that names people follows a new holder', () => {
    expect(detailsPatch(explicit, { cardholderId: JAMIE })).toEqual({
      cardholderId: JAMIE,
      perCardholderMemberIds: null,
    });
    expect(detailsPatch({ ...card, carriedBy: [JAMIE] }, { cardholderId: JAMIE })).toEqual({
      cardholderId: JAMIE,
    });
  });

  test('turning the last other off goes back to the holder alone', () => {
    expect(detailsPatch(explicit, { others: [] })).toEqual({ perCardholderMemberIds: null });
  });
});

test('nothing edited, nothing written', () => {
  expect(detailsPatch(card, {})).toEqual({});
  expect(detailsPatch(card, { carriedBy: [ROBIN], notes: 'In the drawer ' })).toEqual({});
});

test('a closed card cannot be said to open after it closed', () => {
  const closed: CardInstance = { ...plain, status: 'closed', closedOn: '2029-01-01' };
  const draft = merged(detailsOfCard(closed), { openDate: '2029-02-01' });
  expect(checkDetails(draft, TODAY, closed).openDate).toBe('This is after the day it was closed.');
});

describe('closing and changing', () => {
  const changed: CardInstance = {
    ...plain,
    templateId: 'example/premium',
    previousTemplates: [{ templateId: 'example/travel', until: '2029-06-30' }],
  };

  test('a close day lies between the last change and today', () => {
    expect(closeDayError(changed, '2029-06-30', TODAY)).toBe(
      'This is before its last change of card.',
    );
    expect(closeDayError(changed, '2029-07-01', TODAY)).toBeNull();
    expect(closeDayError(changed, '2030-03-16', TODAY)).toBe('This day hasn’t come yet.');
    expect(closeDayError(changed, '2029-02-30', TODAY)).toBe('Enter the day it was closed.');
  });

  test('a second change comes after the first', () => {
    expect(changeDayError(changed, '2029-07-01', TODAY)).toBe('This isn’t after its last change.');
    expect(changeDayError(changed, '2029-07-02', TODAY)).toBeNull();
  });

  test('a change on the first of the month ends the old product the day before', () => {
    expect(changePatch(changed, 'example/other', '2030-03-01')).toEqual({
      templateId: 'example/other',
      previousTemplates: [
        { templateId: 'example/travel', until: '2029-06-30' },
        { templateId: 'example/premium', until: '2030-02-28' },
      ],
    });
  });

  test('undoing takes back the last one', () => {
    const twice = { ...changed, ...changePatch(changed, 'example/other', '2030-03-01') };
    expect(undoChangePatch(twice as CardInstance)).toMatchObject({
      templateId: 'example/premium',
      previousTemplates: changed.previousTemplates,
    });
    expect(undoChangePatch(changed)).toEqual({
      templateId: 'example/travel',
      previousTemplates: null,
    });
    expect(undoChangePatch(plain)).toBeNull();
  });
});

describe('history', () => {
  const data = fixtureHousehold();
  const empty = { vouchers: [], offers: [], enrollments: [] };
  const fresh: CardInstance = { ...plain, id: 'fresh' };

  test('a ledger event, a counter or a linked item is history', () => {
    expect(hasHistory(fresh, data.ledger, data)).toBe(false);
    expect(hasHistory(plain, data.ledger, empty)).toBe(true);
    expect(hasHistory({ ...fresh, spendByPeriod: { '2030': { cents: 1 } } }, [], empty)).toBe(true);
    const calibrated = { cents: 0, asOf: TODAY, setAt: '2030-03-15T00:00:00.000Z' };
    expect(hasHistory({ ...fresh, spendByPeriod: { '2030': calibrated } }, [], empty)).toBe(true);
    expect(hasHistory({ ...card, id: CARD }, [], data)).toBe(true);
    expect(
      hasHistory(fresh, [], {
        ...empty,
        offers: data.offers.map((offer) => ({ ...offer, cardInstanceId: 'fresh' })),
      }),
    ).toBe(true);
  });

  test('another card’s history is not this one’s', () => {
    expect(hasHistory({ ...fresh, id: PLAIN_CARD + 'x' }, data.ledger, data)).toBe(false);
  });
});
