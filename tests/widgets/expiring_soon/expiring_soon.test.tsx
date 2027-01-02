import '../../ui/helpers.ts';
import { act, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import widget from '../../../src/widgets/expiring_soon/index.tsx';
import { emptyHousehold } from '../../data/fixture.ts';
import {
  button,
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

const LIST = 'Resetting soon';
const EMPTY = 'No credit with something left resets in the next 45 days';

/** Monthly credits, the first worth the most. */
const monthlyOnes = (count: number) =>
  catalogOf(
    Array.from({ length: count }, (_, i) => ({
      id: `credit-${i + 1}`,
      name: `Credit ${i + 1}`,
      category: 'other',
      frequency: 'monthly' as const,
      valueCents: (count - i) * 100,
    })),
  );

const names = () => rows(LIST).map((text) => /^Credit \d+/.exec(text)?.[0]);

test('what is left and resets soon, with a shared day said once', async () => {
  await show(<widget.Component />);
  expect(screen.getByText('Resets Apr 1')).toBeDefined();
  expect(rows(LIST)).toEqual([
    'Hotel credit $50 available Example 1',
    'Dining credit $15 of $25 left Example 1',
    'Streaming credit $10 available Example 1',
    'Fitness class Available Example 1',
  ]);
  await expectAccessible();
});

test('a checked-off credit leaves, focus moves on, and Undo brings it back', async () => {
  const repository = await show(<widget.Component />);
  await tap('Log $50: Hotel credit, Example 1');
  expect(rows(LIST)[0]).toBe('Dining credit $15 of $25 left Example 1');
  expect(document.activeElement?.textContent).toContain('Dining credit');
  await tap('Undo');
  expect(rows(LIST)[0]).toBe('Hotel credit $50 available Example 1');
  expect(claimsOf(repository, 'hotel')).toEqual([]);
});

test('part of an amount can be logged, and the rest stays listed', async () => {
  const repository = await show(<widget.Component />);
  await tap(/^Streaming credit/);
  await tap('Other amount');
  await type('Amount', '4');
  await submit('Log');
  expect(claimsOf(repository, 'stream')).toMatchObject([{ amountCents: 400 }]);
  expect(rows(LIST)[2]).toBe('Streaming credit $6 of $10 left Example 1');
});

test('five rows, and the rest on request', async () => {
  await show(<widget.Component />, { catalog: monthlyOnes(7) });
  expect(names()).toHaveLength(5);
  await tap('Show 2 more');
  expect(names()).toHaveLength(7);
  expect(button('Show fewer').getAttribute('aria-expanded')).toBe('true');
  await expectAccessible();
  await tap('Show fewer');
  expect(names()).toHaveLength(5);
});

test('the next one takes the place of one that leaves', async () => {
  await show(<widget.Component />, { catalog: monthlyOnes(6) });
  await tap('Log $6: Credit 1, Example 1');
  expect(names()).toEqual(['Credit 2', 'Credit 3', 'Credit 4', 'Credit 5', 'Credit 6']);
  expect(screen.queryByRole('button', { name: /more/ })).toBeNull();
});

test('after the last one it says so, and focus stays in the widget', async () => {
  await show(<widget.Component />, { catalog: monthlyOnes(1) });
  expect(rows(LIST)).toEqual(['Credit 1 $1 available Example 1 · Resets Apr 1']);
  await tap('Log $1: Credit 1, Example 1');
  expect(screen.getByText(EMPTY)).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('list', { name: LIST }));
});

test('without any card, it says so', async () => {
  await show(<widget.Component />, { data: emptyHousehold() });
  expect(screen.getByText(EMPTY)).toBeDefined();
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
  expect(screen.queryByText(EMPTY)).toBeNull();
  await act(async () => fail?.(new Error('offline')));
  expect(screen.getByText('The credits can’t be read')).toBeDefined();
  await expectAccessible();
  broken = false;
  await tap('Try again');
  expect(rows(LIST)).toHaveLength(4);
});
