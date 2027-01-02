import '../../ui/helpers.ts';
import { act, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import widget from '../../../src/widgets/monthly_credits/index.tsx';
import { emptyHousehold } from '../../data/fixture.ts';
import {
  claimsOf,
  expectAccessible,
  freezeEachTest,
  NEW_MONTH,
  rows,
  show,
  submit,
  tap,
  type,
  wakeUpAt,
} from '../../ledger-ui/household.tsx';

freezeEachTest();

test('every monthly credit is there, used ones too, and the shared reset day once', async () => {
  await show(<widget.Component />);
  expect(screen.getByText('Resets Apr 1')).toBeDefined();
  expect(rows('Monthly credits')).toEqual([
    'Dining credit $15 of $25 left Example 1',
    'Streaming credit $10 available Example 1',
    'Ride credit $15 used Example 1',
    'Office credit $20 pending Example 1',
    'Fitness class Available Example 1',
  ]);
  await expectAccessible();
});

test('one that hasn’t started is listed with its day, and can’t be checked off', async () => {
  await show(<widget.Component />);
  expect(rows('Monthly credits, not started')).toEqual([
    'Grocery credit Example 1 · Starts Jul 1, 2030',
  ]);
  expect(screen.queryByRole('button', { name: /Grocery/ })).toBeNull();
});

test('a used credit keeps its place', async () => {
  await show(<widget.Component />);
  await tap('Log $15: Dining credit, Example 1');
  expect(rows('Monthly credits')[0]).toBe('Dining credit $25 used Example 1');
});

test('without any, it says so', async () => {
  await show(<widget.Component />, { data: emptyHousehold() });
  expect(screen.getByText('No open card has a monthly credit')).toBeDefined();
  await expectAccessible();
});

test('it waits, and after a failure tries again', async () => {
  let fail: ((error: Error) => void) | undefined;
  let broken = true;
  await show(<widget.Component />, {
    change: ({ cards }) => {
      const watch = cards.watch.bind(cards);
      cards.watch = (onValue, onError) => {
        if (!broken) return watch(onValue, onError);
        fail = onError;
        return () => undefined;
      };
    },
  });
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByText('No open card has a monthly credit')).toBeNull();
  await act(async () => fail?.(new Error('offline')));
  expect(screen.getByText('The credits can’t be read')).toBeDefined();
  await expectAccessible();
  broken = false;
  await tap('Try again');
  expect(rows('Monthly credits')).toHaveLength(5);
});

test('a form stays open at midnight with what was typed, and logs in the new month', async () => {
  const repository = await show(<widget.Component />);
  await tap(/^Dining credit/);
  await tap('Other amount');
  await type('Amount', '4.50');
  await wakeUpAt(NEW_MONTH);
  expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('4.50');
  expect(screen.getByText('$25 left in April 2030')).toBeDefined();
  await submit('Log');
  expect(claimsOf(repository, 'dining-credit').at(-1)).toMatchObject({
    amountCents: 450,
    periodKey: '2030-04',
  });
  expect(rows('Monthly credits')[0]).toBe('Dining credit $20.50 of $25 left Example 1');
});
