import '../../ui/helpers.ts';
import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { Frequency } from '../../../src/shared/domain/index.ts';
import widget from '../../../src/widgets/annual_credits/index.tsx';
import monthly from '../../../src/widgets/monthly_credits/index.tsx';
import periodic from '../../../src/widgets/periodic_credits/index.tsx';
import {
  catalogOf,
  claimsOf,
  expectAccessible,
  freezeEachTest,
  rows,
  show,
  submit,
  tap,
  type,
} from '../../ledger-ui/household.tsx';

freezeEachTest();

test('calendar-year, cardmember-year, and rarer credits', async () => {
  await show(<widget.Component />);
  expect(rows('Calendar year')).toEqual([
    'Airline credit $200 available Example 1',
    'Companion credit $300, locked Example 1 Unlocks at $25,000 of spend · $1,000 so far',
  ]);
  expect(rows('Cardmember year')).toEqual([
    'Resort credit $100 available Example 1 · Robin',
    'Resort credit $100 used Example 1 · Jamie',
  ]);
  expect(rows('Every few years, or once')).toEqual([
    'Entry program fee $120 available Example 1 · Every 4 years after use',
    'Welcome gift Available Example 1 · One time',
  ]);
  await expectAccessible();
});

test('a yearly credit is used in parts', async () => {
  const repository = await show(<widget.Component />);
  await tap(/^Airline credit/);
  await tap('Other amount or day');
  await type('Amount', '35');
  await submit('Log');
  expect(claimsOf(repository, 'air')).toMatchObject([{ amountCents: 3_500, periodKey: '2030' }]);
  expect(rows('Calendar year')[0]).toContain('$165 of $200 left');
});

test('a credit of any frequency is in exactly one widget', async () => {
  const every: Record<Frequency, true> = {
    monthly: true,
    quarterly: true,
    semi_annual: true,
    annual: true,
    cardmember_year: true,
    multi_year: true,
    one_time: true,
  };
  const names = Object.keys(every) as Frequency[];
  const benefits = names.map((frequency) => ({
    id: frequency,
    name: `Credit ${frequency}`,
    category: 'other' as const,
    frequency,
    valueCents: 1_000,
  }));
  await show(
    [monthly, periodic, widget].map((w) => <w.Component key={w.id} />),
    {
      catalog: catalogOf(benefits),
    },
  );
  for (const { name } of benefits) expect(screen.getAllByText(name)).toHaveLength(1);
});
