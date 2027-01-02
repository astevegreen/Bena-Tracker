import '../../ui/helpers.ts';
import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import widget from '../../../src/widgets/periodic_credits/index.tsx';
import { testCatalog } from '../../app/session.tsx';
import { expectAccessible, freezeEachTest, rows, show } from '../../ledger-ui/household.tsx';

freezeEachTest();

test('quarterly and half-year credits, each under their own heading', async () => {
  await show(<widget.Component />);
  expect(rows('This quarter')).toEqual(['Hotel credit $50 available Example 1 · Resets Apr 1']);
  expect(rows('This half-year')).toEqual(['Shop credit $50 available Example 1 · Resets Jul 1']);
  await expectAccessible();
});

test('without any, it says so', async () => {
  await show(<widget.Component />, { catalog: testCatalog });
  expect(screen.getByText('No open card has a quarterly or half-year credit')).toBeDefined();
  expect(screen.queryByText('This quarter')).toBeNull();
});
