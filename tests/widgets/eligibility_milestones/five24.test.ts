import { describe, expect, test } from 'vitest';
import { dropsOn, five24 } from '../../../src/widgets/eligibility_milestones/five24.ts';
import { account, catalogOfProducts, product } from './household.ts';

const catalog = catalogOfProducts(
  product('example/personal'),
  product('example/business', { isBusiness: true, countsToward524: false }),
);
const count = (today: string, ...cards: Parameters<typeof five24>[0]) =>
  five24(cards, catalog, 'robin', today).counted.length;

describe('when a card stops counting', () => {
  test('on the first of the month after its second anniversary', () => {
    expect(dropsOn('2028-03-15')).toBe('2030-04-01');
  });

  test('the day before, the day itself and the day after', () => {
    const card = account('a', { openDate: '2028-03-15' });
    expect(count('2030-03-31', card)).toBe(1);
    expect(count('2030-04-01', card)).toBe(0);
    expect(count('2030-04-02', card)).toBe(0);
  });

  test('the anniversary itself still counts', () => {
    expect(count('2030-03-15', account('a', { openDate: '2028-03-15' }))).toBe(1);
  });

  test.each([
    // The first and last day of a month drop off together.
    ['2028-03-01', '2030-04-01'],
    ['2028-03-31', '2030-04-01'],
    // Month ends and a leap day, whose anniversary doesn't exist.
    ['2028-01-31', '2030-02-01'],
    ['2028-02-29', '2030-03-01'],
    ['2028-12-31', '2031-01-01'],
    ['2029-12-31', '2032-01-01'],
  ])('a card opened on %s stops on %s', (opened, ends) => {
    expect(dropsOn(opened)).toBe(ends);
  });

  test('a card opened after today is not counted', () => {
    expect(count('2030-01-01', account('a', { openDate: '2030-01-02' }))).toBe(0);
  });
});

test('a closed card still counts', () => {
  const closed = account('a', { status: 'closed', closedOn: '2029-06-01' });
  expect(count('2030-03-15', closed)).toBe(1);
});

test('a product change is one account, by the day and product it was opened as', () => {
  const changed = account('a', {
    openDate: '2028-03-15',
    templateId: 'example/personal',
    previousTemplates: [{ templateId: 'example/business', until: '2029-12-31' }],
  });
  const result = five24([changed], catalog, 'robin', '2030-03-15');
  // It opened as a business card, which doesn't count.
  expect(result.counted).toHaveLength(0);
  expect(result.notCounted).toHaveLength(1);

  const other = account('b', {
    templateId: 'example/business',
    previousTemplates: [{ templateId: 'example/personal', until: '2029-12-31' }],
  });
  expect(five24([other], catalog, 'robin', '2030-03-15').counted).toHaveLength(1);
});

test('business cards are listed as not counted', () => {
  const result = five24(
    [account('a', { templateId: 'example/business' })],
    catalog,
    'robin',
    '2030-03-15',
  );
  expect(result.counted).toHaveLength(0);
  expect(result.notCounted.map((entry) => entry.card.id)).toEqual(['a']);
});

test('a product the catalog lacks is counted, and says so', () => {
  const result = five24(
    [account('a', { templateId: 'example/gone' })],
    catalog,
    'robin',
    '2030-03-15',
  );
  expect(result.counted[0]?.unknownProduct).toBe(true);
});

describe('authorized users', () => {
  test('an account the holder was added to counts, marked', () => {
    const result = five24(
      [account('a', { isAuthorizedUser: true })],
      catalog,
      'robin',
      '2030-03-15',
    );
    expect(result.counted).toHaveLength(1);
    expect(result.asAuthorizedUser).toBe(1);
    expect(result.counted[0]?.asAuthorizedUser).toBe(true);
  });

  test('a person given the per-person benefits counts it as an authorized user', () => {
    const card = account('a', { perCardholderMemberIds: ['robin', 'jamie'] });
    const jamie = five24([card], catalog, 'jamie', '2030-03-15');
    expect(jamie.counted[0]?.asAuthorizedUser).toBe(true);
    expect(five24([card], catalog, 'robin', '2030-03-15').asAuthorizedUser).toBe(0);
  });

  test('someone who only carries the card does not count it', () => {
    const card = account('a', { carriedBy: ['robin', 'jamie'] });
    expect(five24([card], catalog, 'jamie', '2030-03-15').counted).toHaveLength(0);
  });
});

describe('the next one to drop off', () => {
  const opened = (id: string, openDate: string) => account(id, { openDate });
  const five = [
    opened('e', '2029-09-10'),
    opened('a', '2028-04-10'),
    opened('c', '2028-09-10'),
    opened('b', '2028-06-10'),
    opened('d', '2029-04-10'),
  ];

  test('the soonest comes first, and under five from when enough have gone', () => {
    const result = five24(five, catalog, 'robin', '2030-01-01');
    expect(result.counted.map((entry) => entry.card.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(result.nextDrop).toBe('2030-05-01');
    expect(result.underLimitOn).toBe('2030-05-01');
  });

  test('with six, two must go', () => {
    const result = five24([...five, opened('f', '2029-10-01')], catalog, 'robin', '2030-01-01');
    expect(result.underLimitOn).toBe('2030-07-01');
  });

  test('below five there is nothing to wait for', () => {
    const result = five24(five.slice(0, 4), catalog, 'robin', '2030-01-01');
    expect(result.underLimitOn).toBeNull();
  });

  test('nothing counted', () => {
    const result = five24([], catalog, 'robin', '2030-01-01');
    expect(result).toMatchObject({ nextDrop: null, underLimitOn: null });
  });
});
