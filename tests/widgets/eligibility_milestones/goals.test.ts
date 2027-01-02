import { describe, expect, test } from 'vitest';
import type { CardInstance } from '../../../src/shared/domain/index.ts';
import { foldLedger } from '../../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../../src/shared/ledger/states.ts';
import { bonusGoals, unlockGoals } from '../../../src/widgets/eligibility_milestones/goals.ts';
import { account, catalogOfProducts, product } from './household.ts';

const signupBonus = {
  targetCents: 100_000,
  spend: { cents: 25_000, asOf: '2030-03-01', setAt: '2030-03-01T12:00:00.000Z' },
  deadline: '2030-04-10',
  completed: false,
};

describe('sign-up bonuses', () => {
  const card = account('a', { openDate: '2030-01-10', signupBonus });

  test('show through the deadline, not after it', () => {
    expect(bonusGoals([card], '2030-04-09')).toHaveLength(1);
    expect(bonusGoals([card], '2030-04-10')).toEqual([
      expect.objectContaining({
        spentCents: 25_000,
        targetCents: 100_000,
        asOf: '2030-03-01',
        deadline: '2030-04-10',
        countsFrom: '2030-01-10',
        counter: { kind: 'signup_bonus' },
      }),
    ]);
    expect(bonusGoals([card], '2030-04-11')).toEqual([]);
  });

  test('leave out earned ones and closed cards', () => {
    const earned = account('b', { signupBonus: { ...signupBonus, completed: true } });
    const closed = account('c', { signupBonus, status: 'closed' });
    expect(bonusGoals([earned, closed, account('d')], '2030-01-01')).toEqual([]);
  });

  test('the soonest deadline comes first', () => {
    const later = account('b', { signupBonus: { ...signupBonus, deadline: '2030-06-01' } });
    expect(bonusGoals([later, card], '2030-01-01').map((goal) => goal.card.id)).toEqual(['a', 'b']);
  });
});

describe('spend-unlocked benefits', () => {
  const catalog = catalogOfProducts(
    product('example/personal', {
      benefits: [
        {
          id: 'companion',
          name: 'Companion ticket',
          category: 'airline',
          frequency: 'annual',
          valueCents: null,
          perCardholder: true,
          unlock: { spendCents: 2_000_000, period: 'calendar_year' },
        },
        {
          id: 'night',
          name: 'Free night',
          category: 'lodging',
          frequency: 'cardmember_year',
          valueCents: 30_000,
          unlock: { spendCents: 1_500_000, period: 'cardmember_year' },
        },
      ],
    }),
  );
  const card: CardInstance = account('a', {
    openDate: '2028-05-20',
    renewalDate: '2029-05-20',
    perCardholderMemberIds: ['robin', 'jamie'],
    spendByPeriod: { '2030': { cents: 750_000 }, CY2029: { cents: 10_000 } },
  });
  const states = benefitStates({
    cards: [card],
    catalog,
    ledger: foldLedger([]),
    today: '2030-03-15',
  });

  test('give one goal a benefit, with the year’s own end and counter', () => {
    expect(unlockGoals(states, '2030-03-15')).toEqual([
      expect.objectContaining({
        name: 'Free night',
        spentCents: 10_000,
        deadline: '2030-05-19',
        countsFrom: '2029-05-20',
        counter: { kind: 'period', periodKey: 'CY2029' },
      }),
      expect.objectContaining({
        name: 'Companion ticket',
        spentCents: 750_000,
        targetCents: 2_000_000,
        deadline: '2030-12-31',
        countsFrom: '2030-01-01',
        counter: { kind: 'period', periodKey: '2030' },
      }),
    ]);
  });
});
