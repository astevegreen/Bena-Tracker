import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { HouseholdData, Voucher } from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/vouchers_wallet/index.tsx';
import { freezeToday, testCatalog, testSession, type TestSession } from '../../app/session.tsx';
import { emptyHousehold, fixtureHousehold, ROBIN } from '../../data/fixture.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

async function open(data: HouseholdData = fixtureHousehold()) {
  const session = testSession(data);
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog: testCatalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  await screen.findByRole('button', { name: 'Add voucher' });
  return session;
}

const saved = ({ repository }: TestSession) =>
  new Promise<readonly Voucher[]>((resolve) => void repository.vouchers.watch(resolve));

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

test('an empty wallet says so', async () => {
  await open(emptyHousehold());
  expect(screen.getByText('No active vouchers')).toBeDefined();
});

test('adding focuses the first missing field, then saves', async () => {
  const session = await open(emptyHousehold());
  await tap('Add voucher');
  expect(
    screen.getByRole('textbox', { name: 'Description', description: /redemption codes/ }),
  ).toBeDefined();
  await tap('Save');
  expect(document.activeElement).toBe(screen.getByLabelText('Issued by'));
  expect(screen.getByText('Enter who issued it.')).toBeDefined();

  type('Issued by', 'Sample Air');
  type('Description', 'Flight credit');
  type(/Dollar value/, '150');
  type('Last day to use it', '2030-09-01');
  await tap('Save');

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Use by Sep 1, 2030')).toBeDefined();
  expect(screen.getByText('$150')).toBeDefined();
  expect(await saved(session)).toMatchObject([
    { program: 'Sample Air', valueCents: 15_000, issuedOn: '2030-03-15', redeemed: false },
  ]);
});

test('editing keeps what the form did not change', async () => {
  const session = await open();
  await tap('Edit One night, Example Hotels');
  // Someone else changes the notes while the form is open.
  await act(() => session.repository.vouchers.patch('voucher-1', { notes: 'Changed elsewhere' }));
  type('Description', 'Two nights');
  await tap('Save');
  expect((await saved(session))[0]).toMatchObject({
    description: 'Two nights',
    notes: 'Changed elsewhere',
  });
});

test('redeeming folds it away, and Undo brings it back', async () => {
  const session = await open();
  await tap('Mark One night, Example Hotels redeemed');
  expect(screen.getByText('Redeemed and expired (1)')).toBeDefined();
  expect(screen.getByText('No active vouchers')).toBeDefined();
  expect((await saved(session))[0]).toMatchObject({ redeemed: true, redeemedOn: '2030-03-15' });
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add voucher' })),
  );

  await tap('Undo');
  expect(screen.queryByText(/Redeemed and expired/)).toBeNull();
  const [voucher] = await saved(session);
  expect(voucher?.redeemed).toBe(false);
  expect(voucher).not.toHaveProperty('redeemedOn');
});

test('a folded one can be marked not redeemed', async () => {
  const data = fixtureHousehold();
  data.vouchers = data.vouchers.map((voucher) => ({
    ...voucher,
    redeemed: true,
    redeemedOn: '2030-03-01',
    memberId: ROBIN,
  }));
  const session = await open(data);
  expect(screen.getByText('Redeemed Mar 1, 2030')).toBeDefined();
  expect(screen.getByText(/· Robin/)).toBeDefined();
  await tap('Mark One night, Example Hotels not redeemed');
  expect((await saved(session))[0]?.redeemed).toBe(false);
});

test('deleting asks first', async () => {
  const session = await open();
  await tap('Edit One night, Example Hotels');
  await tap('Delete');
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText(/can’t be undone/)).toBeDefined();
  await tap('Keep it');
  expect(await saved(session)).toHaveLength(1);

  await tap('Edit One night, Example Hotels');
  await tap('Delete');
  await tap('Delete voucher');
  expect(await saved(session)).toHaveLength(0);
  expect(screen.getByText('No active vouchers')).toBeDefined();
});
