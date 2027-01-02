import { expect, it } from 'vitest';
import { readReminders } from '../../../src/shared/calendar/index.ts';
import { foldLedger } from '../../../src/shared/ledger/fold.ts';
import { benefitStates } from '../../../src/shared/ledger/states.ts';
import { rollingKey } from '../../../src/shared/periods/periods.ts';
import { benefit, card, catalogOf, claim, template } from '../ledger/fixtures.ts';
import { household, noon } from './household.ts';

it('has the same states as the whole ledger gives, on any day', () => {
  const catalog = catalogOf(
    template([
      benefit({ id: 'monthly' }),
      benefit({ id: 'rolling', frequency: 'multi_year', everyYears: 4 }),
      benefit({ id: 'once', frequency: 'one_time' }),
      // Changed from yearly to rolling, so its older claims count in the window.
      benefit({ id: 'changed', frequency: 'annual', effectiveTo: '2026-12-31' }),
      benefit({
        id: 'changed',
        frequency: 'multi_year',
        everyYears: 2,
        effectiveFrom: '2027-01-01',
      }),
    ]),
  );
  const cards = [card()];
  const ledger = [
    claim('a', { benefitId: 'monthly' }),
    claim('b', {
      benefitId: 'rolling',
      claimedOn: '2025-02-01',
      periodKey: rollingKey('2025-02-01'),
    }),
    claim('c', { benefitId: 'once', claimedOn: '2025-02-01', periodKey: 'ONCE' }),
    claim('d', { benefitId: 'changed', claimedOn: '2026-05-01', periodKey: '2026' }),
  ];
  const reminders = readReminders(household({ cards, ledger }), catalog, noon('2027-03-10'));
  expect(reminders.today).toBe('2027-03-10');
  expect(reminders.states.map((state) => state.claims.length)).toEqual([1, 1, 1, 1]);
  for (const today of ['2026-12-31', '2027-03-10', '2029-06-01']) {
    const whole = benefitStates({ cards, catalog, ledger: foldLedger(ledger), today });
    const read = readReminders(household({ cards, ledger }), catalog, noon(today));
    expect(read.states).toEqual(whole);
    const some = reminders.statesOn(today, new Set(['rolling', 'changed']));
    expect(some.map(({ template: _, ...state }) => state)).toEqual(
      whole
        .filter((state) => ['rolling', 'changed'].includes(state.benefit.id))
        .map(({ template: _, ...state }) => state),
    );
  }
});
