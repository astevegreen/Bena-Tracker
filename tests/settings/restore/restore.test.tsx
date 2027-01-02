import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import section from '../../../src/settings/sections/restore/index.tsx';
import { fixtureHousehold, JAMIE, TODAY } from '../../data/fixture.ts';
import { household, show, tap } from '../household/show.tsx';
import { backupOf } from '../../import/files.ts';
// Loaded with the file, so that no test's wait includes compiling it: the screen imports it on demand.
import '../../../src/import/index.ts';
import { IN_TOAST } from '../../ui/in-toast.ts';

const pick = async (contents: unknown) => {
  const text = typeof contents === 'string' ? contents : JSON.stringify(contents);
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Backup file'), {
      target: { files: [new File([text], 'backup.json', { type: 'application/json' })] },
    });
  });
};

const said = (words: string | RegExp) =>
  waitFor(() => expect(screen.getByText(words)).toBeDefined());

/** A file that renames the household and adds a voucher. */
const newer = () => {
  const data = fixtureHousehold();
  data.settings.name = 'Restored household';
  data.vouchers.push({
    id: 'voucher-2',
    kind: 'companion',
    program: 'Example Air',
    description: 'Companion pass',
    issuedOn: TODAY,
    expiresOn: '2031-03-15',
    redeemed: false,
  });
  return backupOf(data);
};

test('a file that fails the check says where, and nothing changes', async () => {
  const { session } = await show(section);
  const restore = vi.spyOn(session.repository, 'restoreBackup');
  await pick('not a backup');
  await said(/isn’t valid JSON/);
  const damaged = newer();
  Object.assign(damaged.data.cards[0] as object, { openDate: 'soon' });
  await pick(damaged);
  await said(/Card 1, "openDate"/);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(restore).not.toHaveBeenCalled();
});

test('shows what will happen, and writes only after the confirmation', async () => {
  const { session } = await show(section);
  const restore = vi.spyOn(session.repository, 'restoreBackup');
  await pick(newer());
  const sheet = await screen.findByRole('dialog', { name: 'Restore from a backup' });
  await said(/File made March 15, 2030/);
  expect(within(sheet).getByText('Restoring adds and replaces. It deletes nothing.')).toBeDefined();
  const vouchers = within(sheet).getByRole('row', { name: /Vouchers/ });
  expect(
    within(vouchers)
      .getAllByRole('cell')
      .map((c) => c.textContent),
  ).toEqual(['1', '0', '1']);
  expect(within(sheet).getByText('Household settings that change: Household name.')).toBeDefined();
  expect(within(sheet).getByText('Log: 3 already here.')).toBeDefined();
  expect(restore).not.toHaveBeenCalled();

  await tap('Restore');
  await said(/^Restored: 0 log entries added, \d+ other records written\./);
  const after = await household(session);
  expect(after.settings.name).toBe('Restored household');
  expect(after.vouchers).toHaveLength(2);
});

test('cancelling writes nothing', async () => {
  const { session } = await show(section);
  await pick(newer());
  await screen.findByRole('button', { name: 'Restore' });
  await tap('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((await household(session)).vouchers).toHaveLength(1);
});

test('a file with nothing new offers no restore', async () => {
  await show(section);
  await pick(backupOf());
  await said('Everything in this file is already here.');
  expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
});

test('a failure part-way says to try again, which finishes it', async () => {
  const { session } = await show(section);
  const restore = vi
    .spyOn(session.repository, 'restoreBackup')
    .mockRejectedValueOnce(new Error('offline'));
  await pick(newer());
  await screen.findByRole('button', { name: 'Restore' });
  await tap('Restore');
  await said(/only part of the file may be in\. Try again/);
  await tap('Try again');
  await said(/^Restored:/);
  expect(restore).toHaveBeenCalledTimes(2);
});

test('a household that changed meanwhile is shown again before anything is written', async () => {
  const { session } = await show(section);
  const restore = vi.spyOn(session.repository, 'restoreBackup');
  await pick(newer());
  await screen.findByRole('button', { name: 'Restore' });
  await act(() => session.repository.members.patch(JAMIE, { name: 'Jay' }));

  await tap('Restore');
  await said(/changed while this was open, so nothing was restored yet/);
  expect(restore).not.toHaveBeenCalled();

  await tap('Restore');
  await said(/^Restored:/);
  expect(restore).toHaveBeenCalledOnce();
});

test('closing at once still says that nothing was restored', async () => {
  const { session } = await show(section);
  const restore = vi.spyOn(session.repository, 'restoreBackup');
  await pick(newer());
  await screen.findByRole('button', { name: 'Restore' });
  const before = await session.repository.exportBackup();
  const changed = structuredClone(before);
  changed.data.vouchers = [];
  let answer = () => {};
  vi.spyOn(session.repository, 'exportBackup').mockReturnValueOnce(
    new Promise((resolve) => {
      answer = () => resolve(changed);
    }),
  );

  await tap('Restore');
  // The sheet's own close button; the one under it does the same.
  await act(async () => screen.getAllByRole('button', { name: 'Close' })[0]?.click());
  await act(async () => answer());
  await waitFor(() => expect(screen.getByText(/nothing was restored yet/, IN_TOAST)).toBeDefined());
  expect(restore).not.toHaveBeenCalled();
});
