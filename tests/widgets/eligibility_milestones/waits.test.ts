import { describe, expect, test } from 'vitest';
import type { CardInstance, SignupBonus } from '../../../src/shared/domain/index.ts';
import { bonusWaits } from '../../../src/widgets/eligibility_milestones/waits.ts';
import { account, catalogOfProducts, product } from './household.ts';

const catalog = catalogOfProducts(
  product('example/personal', { rule: { cooldownMonths: 24, note: 'Two years.' } }),
  product('example/once', {
    rule: { oncePerLifetime: true, familyTemplateIds: ['example/relative'] },
  }),
  product('example/relative'),
  product('example/words', { rule: { note: 'Offers vary.' } }),
  product('example/silent'),
);

const bonus = (over: Partial<SignupBonus> = {}): SignupBonus => ({
  targetCents: 100_000,
  spend: { cents: 100_000 },
  deadline: '2028-04-30',
  completed: true,
  ...over,
});

const waits = (today: string, ...cards: CardInstance[]) =>
  bonusWaits(cards, catalog, 'robin', today).map(({ template, status, until, holdsNow }) => ({
    id: template.id,
    status,
    until,
    holdsNow,
  }));

describe('a wait of months', () => {
  const card = account('a', { signupBonus: bonus() });

  test('runs from the spend deadline: the day before, the day it ends and the day after', () => {
    expect(waits('2030-04-29', card)).toEqual([
      { id: 'example/personal', status: 'waiting', until: '2030-04-30', holdsNow: true },
    ]);
    expect(waits('2030-04-30', card)[0]?.status).toBe('ended');
    expect(waits('2030-05-01', card)[0]?.status).toBe('ended');
  });

  test('a month end stays inside its month', () => {
    const leap = account('a', { signupBonus: bonus({ deadline: '2028-02-29' }) });
    expect(waits('2030-01-01', leap)[0]?.until).toBe('2030-02-28');
  });

  test('the latest bonus counts', () => {
    const second = account('b', { signupBonus: bonus({ deadline: '2029-07-01' }) });
    expect(waits('2030-06-01', card, second)[0]?.until).toBe('2031-07-01');
  });

  test('a target met counts as earned, even when not marked', () => {
    const met = account('a', { signupBonus: bonus({ completed: false }) });
    expect(waits('2030-01-01', met)[0]?.status).toBe('waiting');
  });

  test('one still being earned hasn’t started', () => {
    const open = account('a', {
      signupBonus: bonus({ completed: false, spend: { cents: 5 }, deadline: '2030-04-30' }),
    });
    expect(waits('2030-04-30', open)[0]?.status).toBe('earning');
    // Past its deadline with the target unmet, nothing says it was paid.
    expect(waits('2030-05-01', open)[0]?.status).toBe('unrecorded');
  });

  test('no bonus recorded gives no date', () => {
    expect(waits('2030-01-01', account('a'))).toEqual([
      { id: 'example/personal', status: 'unrecorded', until: undefined, holdsNow: true },
    ]);
  });
});

describe('once in a lifetime', () => {
  test('a recorded bonus on a related product counts', () => {
    const card = account('a', {
      templateId: 'example/relative',
      signupBonus: bonus(),
      status: 'closed',
      closedOn: '2029-01-01',
    });
    expect(waits('2040-01-01', card)).toEqual([
      { id: 'example/once', status: 'lifetime', until: undefined, holdsNow: false },
    ]);
  });

  test('held without a bonus on record makes no claim', () => {
    const card = account('a', { templateId: 'example/once' });
    expect(waits('2030-01-01', card)[0]?.status).toBe('unrecorded');
  });
});

test('a rule that is only words makes no claim', () => {
  const card = account('a', { templateId: 'example/words', signupBonus: bonus() });
  const [entry] = bonusWaits([card], catalog, 'robin', '2030-01-01');
  expect(entry).toMatchObject({ status: 'words', note: 'Offers vary.' });
});

describe('product changes', () => {
  test('the bonus belongs to the product the account was then', () => {
    const card = account('a', {
      templateId: 'example/words',
      previousTemplates: [{ templateId: 'example/personal', until: '2029-01-01' }],
      signupBonus: bonus(),
    });
    expect(waits('2030-01-01', card)).toEqual([
      { id: 'example/personal', status: 'waiting', until: '2030-04-30', holdsNow: false },
      { id: 'example/words', status: 'words', until: undefined, holdsNow: true },
    ]);
  });
});

test('another person’s accounts and authorized-user cards say nothing', () => {
  expect(waits('2030-01-01', account('a', { cardholderId: 'jamie' }))).toEqual([]);
  expect(waits('2030-01-01', account('a', { isAuthorizedUser: true }))).toEqual([]);
});

test('a product without a rule says nothing', () => {
  expect(waits('2030-01-01', account('a', { templateId: 'example/silent' }))).toEqual([]);
});
