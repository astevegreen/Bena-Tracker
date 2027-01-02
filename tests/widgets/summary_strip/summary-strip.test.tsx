import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { HouseholdData } from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/summary_strip/index.tsx';
import { freezeToday, testCatalog, testSession, type TestSession } from '../../app/session.tsx';
import { emptyHousehold, fixtureHousehold } from '../../data/fixture.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

function show(session: TestSession) {
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog: testCatalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
}

function open(data: HouseholdData = fixtureHousehold()) {
  const session = testSession(data);
  show(session);
  return session;
}

const figure = (name: string) => screen.getByText(name).nextElementSibling?.textContent;

test('it shows claimed, available, fees and the voucher count', async () => {
  open();
  await screen.findByText('Claimed');
  expect(figure('Claimed')).toBe('$10');
  expect(figure('Available now')).toBe('$15');
  expect(screen.getByText(/current period/)).toBeDefined();
  expect(screen.getByText('1 active voucher without a dollar value')).toBeDefined();
  expect(screen.getByText(/Annual fees/).textContent).toBe('Annual fees: $190 on 2 cards');
});

test('the filter narrows the totals to one person', async () => {
  open();
  await screen.findByText('Claimed');
  fireEvent.click(screen.getByRole('button', { name: 'Jamie' }));
  expect(screen.getByRole('button', { name: 'Jamie', pressed: true })).toBeDefined();
  expect(figure('Claimed')).toBe('$0');
  expect(figure('Available now')).toBe('$0');
  expect(screen.getByText(/Annual fees/).textContent).toBe('Annual fees: $95 on 1 card');
});

test('with fees waived, no fee is shown', async () => {
  const session = open();
  await screen.findByText('Claimed');
  await act(() => session.repository.settings.patch({ feeWaived: true }));
  await waitFor(() => expect(screen.queryByText(/fee/i)).toBeNull());
});

test('an empty household has an empty state', async () => {
  open(emptyHousehold());
  expect(await screen.findByText('No cards or vouchers yet')).toBeDefined();
});

test('pending amounts and vouchers with a value are spelled out', async () => {
  const data = fixtureHousehold();
  data.ledger = data.ledger.map((event) =>
    event.eventId === 'march-claim' ? { ...event, status: 'pending' as const } : event,
  );
  data.vouchers = data.vouchers.map((voucher) => ({ ...voucher, valueCents: 20_000 }));
  open(data);
  await screen.findByText('Claimed');
  expect(figure('Available now')).toBe('$215');
  expect(screen.getByText(/includes/).textContent).toContain('includes $200 in vouchers');
  expect(screen.getByText(/Pending/).textContent).toBe('Pending, not yet posted: $10');
});

test('totals that cannot be read say so', async () => {
  const session = testSession();
  vi.spyOn(session.repository.vouchers, 'watch').mockImplementation((_value, onError) => {
    onError?.(new Error('Unreadable'));
    return () => undefined;
  });
  show(session);
  expect(await screen.findByText('The totals can’t be read')).toBeDefined();
});
