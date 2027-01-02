import '../ui/helpers.ts';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, test } from 'vitest';
import { useBenefitStates } from '../../src/data/hooks.ts';
import { canLog, CreditList, CreditRow } from '../../src/ledger-ui/index.ts';
import { draft, TODAY } from '../data/fixture.ts';
import {
  button,
  claimsOf,
  expectAccessible,
  NEW_MONTH,
  wakeUpAt,
  freezeEachTest,
  rows,
  show,
  tap,
} from './household.tsx';

freezeEachTest();

function Everything() {
  return <CreditList label="Credits" states={useBenefitStates().value ?? []} />;
}
/** A row that hasn't heard of the new day yet. */
function Late() {
  const [state] = useBenefitStates().value ?? [];
  const [first, setFirst] = useState(state);
  if (!first && state) setFirst(state);
  return first ? <CreditRow state={first} onOpen={() => undefined} /> : null;
}
/** Like a list of what is left to use: a credit leaves it once it is used. */
function Unused() {
  return <CreditList label="Credits" states={(useBenefitStates().value ?? []).filter(canLog)} />;
}

test('each row says what the credit is, whose, what is left and when it resets', async () => {
  await show(<Everything />);
  expect(rows('Credits')).toEqual([
    'Dining credit $15 of $25 left Example 1 · Resets Apr 1',
    'Streaming credit $10 available Example 1 · Resets Apr 1',
    'Ride credit $15 used Example 1 · Resets Apr 1',
    'Office credit $20 pending Example 1 · Resets Apr 1',
    'Fitness class Available Example 1 · Resets Apr 1',
    'Hotel credit $50 available Example 1 · Resets Apr 1',
    'Shop credit $50 available Example 1 · Resets Jul 1',
    'Airline credit $200 available Example 1 · Resets Jan 1, 2031',
    'Companion credit $300, locked Example 1 · Resets Jan 1, 2031 Unlocks at $25,000 of spend · $1,000 so far',
    'Resort credit $100 available Example 1 · Robin · Resets Jan 10, 2031',
    'Resort credit $100 used Example 1 · Jamie · Resets Jan 10, 2031',
    'Entry program fee $120 available Example 1 · Every 4 years after use',
    'Welcome gift Available Example 1 · One time',
  ]);
  await expectAccessible();
});

test('one tap logs what is left, and Undo takes it back', async () => {
  const repository = await show(<Everything />);
  await tap('Log $15: Dining credit, Example 1');
  expect(claimsOf(repository, 'dining-credit').at(-1)).toMatchObject({
    amountCents: 1_500,
    claimedOn: TODAY,
    status: 'claimed',
  });
  expect(rows('Credits')[0]).toContain('$25 used');
  // The same button, so neither keyboard nor screen reader loses its place.
  expect(document.activeElement).toBe(button('$25 used: Dining credit, Example 1. Show entries'));
  await tap('Undo');
  expect(rows('Credits')[0]).toContain('$15 of $25 left');
});

test('a credit without a dollar value is marked as used', async () => {
  const repository = await show(<Everything />);
  await tap('Mark as used: Fitness class, Example 1');
  expect(claimsOf(repository, 'class')).toMatchObject([{ amountCents: 0, status: 'claimed' }]);
  expect(rows('Credits')[4]).toContain('Used');
});

test('each person checks off their own', async () => {
  const repository = await show(<Everything />);
  await tap('Log $100: Resort credit, Example 1 · Robin');
  expect(claimsOf(repository, 'resort').map((claim) => claim.memberId)).toEqual(['jamie', 'robin']);
});

test('a second tap before the first has shown logs nothing more', async () => {
  const repository = await show(<Everything />);
  const target = button('Log $10: Streaming credit, Example 1');
  await act(async () => {
    fireEvent.click(target);
    fireEvent.click(target);
  });
  expect(claimsOf(repository, 'stream')).toHaveLength(1);
});

test('a locked credit can be read and not checked off', async () => {
  await show(<Everything />);
  expect(screen.queryByRole('button', { name: /^(Log|Mark).*Companion/ })).toBeNull();
  await tap(/^Companion credit/);
  expect(screen.getByRole('dialog', { name: 'Companion credit' })).toBeDefined();
  expect(screen.getByRole('progressbar', { name: 'Spend so far' })).toBeDefined();
  const sheet = within(screen.getByRole('dialog'));
  expect(sheet.getAllByRole('button').map((b) => b.ariaLabel)).toEqual(['Close', null]);
  // For a day before it was locked.
  expect(sheet.getByRole('button', { name: 'Another day' })).toBeDefined();
  await expectAccessible();
});

test('a row that leaves hands the focus to the one that takes its place', async () => {
  await show(<Unused />);
  await tap('Log $15: Dining credit, Example 1');
  expect(rows('Credits')[0]).toContain('Streaming credit');
  expect(document.activeElement?.textContent).toContain('Streaming credit');
});

test('a sheet stays when its credit leaves the list', async () => {
  const { ledger } = await show(<Unused />);
  await tap(/^Dining credit/);
  // Someone else uses the rest of it.
  await act(async () => void ledger.append(draft({ amountCents: 1_500 })));
  expect(rows('Credits')[0]).toContain('Streaming credit');
  const sheet = within(screen.getByRole('dialog', { name: 'Dining credit' }));
  expect(sheet.getByText('$25 used')).toBeDefined();
});

test('what was left of last month is not logged in the new one', async () => {
  const repository = await show(<Late />);
  const logAll = button('Log $15: Dining credit, Example 1');
  await wakeUpAt(NEW_MONTH);
  expect(logAll).toHaveProperty('disabled', true);
  fireEvent.click(logAll);
  expect(claimsOf(repository, 'dining-credit')).toHaveLength(2);
});
