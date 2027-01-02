import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import section from '../../../src/settings/sections/snapshots/index.tsx';
import { sizeText } from '../../../src/settings/sections/snapshots/words.ts';
import { ServiceError, type SnapshotInfo } from '../../../src/shared/api/index.ts';
import type { HouseholdBackup } from '../../../src/shared/domain/index.ts';
import { freezeToday, testSession, type TestSession } from '../../app/session.tsx';
import { fixtureHousehold } from '../../data/fixture.ts';
import { backupOf } from '../../import/files.ts';
import { household, show, tap } from '../household/show.tsx';
// Loaded with the file, so that no test's wait includes compiling it: the screen imports it on demand.
import '../../../src/import/index.ts';

const downloads: { name: string; file: Blob }[] = [];

beforeEach(() => {
  freezeToday();
  downloads.length = 0;
  const made = new Map<string, Blob>();
  // jsdom has neither.
  URL.createObjectURL = (blob) => {
    const address = `blob:${made.size}`;
    made.set(address, blob as Blob);
    return address;
  };
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ name: this.download, file: made.get(this.href) as Blob });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Just after midnight UTC: still the day before in the household's zone.
const OLDER: SnapshotInfo = { id: 'older', takenAt: '2030-03-07T01:00:00.000Z', bytes: 900 };
const NEWER: SnapshotInfo = { id: 'newer', takenAt: '2030-03-14T09:00:00.000Z', bytes: 1_250_000 };

/** A snapshot that holds one voucher more than the household does. */
const snapshotOf = (): HouseholdBackup => {
  const data = fixtureHousehold();
  data.vouchers.push({
    id: 'voucher-2',
    kind: 'companion',
    program: 'Example Air',
    description: 'Companion pass',
    issuedOn: '2030-03-01',
    expiresOn: '2031-03-15',
    redeemed: false,
  });
  return { ...backupOf(data), exportedAt: NEWER.takenAt };
};

const server = (
  snapshots: SnapshotInfo[] = [OLDER, NEWER],
  kind: TestSession['kind'] = 'household',
) => {
  const session = { ...testSession(), kind };
  const list = vi.spyOn(session.service.snapshots, 'list').mockResolvedValue(snapshots);
  const download = vi.spyOn(session.service.snapshots, 'download').mockResolvedValue(snapshotOf());
  return { session, list, download };
};

const open = (session: TestSession) => show(section, fixtureHousehold(), session);

const said = (words: string | RegExp) =>
  waitFor(() => expect(screen.getByText(words)).toBeDefined());

const NEWEST = 'March 14, 2030';
const download = () => tap(`Download the snapshot of ${NEWEST}`);
const restore = () => tap(`Restore the snapshot of ${NEWEST}`);
const phone = (share: () => Promise<void>) =>
  vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn(share) });

const noViolations = async () => {
  vi.useRealTimers();
  // The section is drawn alone here, without the page's landmarks.
  const result = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(result.violations).toEqual([]);
};

test('lists the newest first, with the day in the household’s zone and the size', async () => {
  await open(server().session);
  const rows = within(screen.getByRole('list', { name: 'Weekly snapshots' })).getAllByRole(
    'listitem',
  );
  expect(rows.map((row) => row.querySelector('div')?.textContent)).toEqual([
    'March 14, 20301.3 MB',
    'March 6, 20301 KB',
  ]);
});

test('writes sizes in KB and MB', () => {
  expect([sizeText(0), sizeText(48_400), sizeText(2_000_000)]).toEqual(['1 KB', '48 KB', '2.0 MB']);
});

test('an empty list is said, not shown as an error', async () => {
  await open(server([]).session);
  expect(screen.getByText(/No snapshots yet\. That is normal at first/)).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('says that the demo makes its snapshot from the sample data', async () => {
  await open(server([NEWER], 'demo').session);
  expect(screen.getByText(/This is the demo: nothing is saved weekly/)).toBeDefined();
});

test.each([
  ['offline', 'household', /You’re offline, so the list can’t be fetched/],
  ['unavailable', 'household', /The server can’t give the list right now/],
  ['not_configured', 'household', /no server set up for weekly snapshots/],
  ['not_configured', 'demo', /The demo has no server, so it keeps no weekly snapshots/],
  ['unauthenticated', 'household', /Your sign-in has run out/],
  ['forbidden', 'household', /isn’t allowed to read/],
] as const)('says why the list can’t be fetched: %s (%s)', async (code, kind, words) => {
  const { session, list } = server([NEWER], kind);
  list.mockRejectedValue(new ServiceError(code, 'from the server'));
  await open(session);
  expect(screen.getByRole('alert').textContent).toMatch(words);
  expect(screen.queryByRole('list')).toBeNull();
});

test('trying again keeps the focus, and moves it to the list once that arrives', async () => {
  const { session, list } = server();
  list
    .mockRejectedValueOnce(new ServiceError('offline', 'no'))
    .mockRejectedValueOnce(new ServiceError('offline', 'no'));
  await open(session);
  const again = screen.getByRole('button', { name: 'Try again' });
  again.focus();
  await tap('Try again');
  expect(document.activeElement).toBe(again);
  await tap('Try again');
  const shown = screen.getByRole('list', { name: 'Weekly snapshots' });
  expect(document.activeElement).toBe(shown.parentElement);
});

test.each([
  ['offline', /You’re offline, so this snapshot can’t be fetched/],
  ['unavailable', /it may be damaged, or the server is having trouble/],
] as const)('says why a snapshot can’t be fetched: %s', async (code, words) => {
  const { session, download: fetched } = server();
  fetched.mockRejectedValue(new ServiceError(code, 'from the server'));
  await open(session);
  await download();
  expect(screen.getByRole('alert').textContent).toMatch(words);
  expect(downloads).toEqual([]);
  await restore();
  expect(screen.getByRole('alert').textContent).toMatch(words);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a snapshot that has aged out is said, and the list is fetched again', async () => {
  const { session, list, download: fetched } = server();
  fetched.mockRejectedValue(new ServiceError('not_found', 'gone'));
  await open(session);
  list.mockResolvedValue([OLDER]);
  await download();
  await said(/no longer kept/);
  expect(list).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(NEWEST)).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('alert'));
});

test('downloads a snapshot under its own day where the browser can’t share', async () => {
  const { session } = server();
  await open(session);
  await download();
  await said('bena-tracker-backup-2030-03-14.json is in your downloads.');
  expect(downloads.map((d) => d.name)).toEqual(['bena-tracker-backup-2030-03-14.json']);
  expect(JSON.parse(await (downloads[0]?.file as Blob).text())).toEqual(snapshotOf());
});

test('shares where it can, and offers another tap when the wait used up the first', async () => {
  let fails = true;
  phone(() =>
    fails ? Promise.reject(new DOMException('late', 'NotAllowedError')) : Promise.resolve(),
  );
  await open(server().session);
  await download();
  await said(/is ready\. Tap Share to save it\./);
  fails = false;
  await tap('Share');
  await said(/^Shared /);
  expect(downloads).toEqual([]);
  await tap('Download instead');
  expect(downloads).toHaveLength(1);
});

test('one fetch at a time', async () => {
  const { session, download: fetched } = server();
  let answer = () => {};
  fetched.mockReturnValue(
    new Promise((resolve) => {
      answer = () => resolve(snapshotOf());
    }),
  );
  await open(session);
  await download();
  await restore();
  expect(screen.getByText('Fetching the snapshot…')).toBeDefined();
  expect(fetched).toHaveBeenCalledOnce();
  await act(async () => answer());
  await said(/is in your downloads/);
});

test('saves nothing once the screen is left', async () => {
  const { session, download: fetched } = server();
  let answer = () => {};
  fetched.mockReturnValue(
    new Promise((resolve) => {
      answer = () => resolve(snapshotOf());
    }),
  );
  const view = await open(session);
  await download();
  view.unmount();
  await act(async () => answer());
  expect(downloads).toEqual([]);
});

test('restores only after the confirmation, and gives the focus back', async () => {
  const { session } = server();
  const write = vi.spyOn(session.repository, 'restoreBackup');
  await open(session);
  const opener = screen.getByRole('button', { name: `Restore the snapshot of ${NEWEST}` });
  opener.focus();
  await restore();
  const sheet = await screen.findByRole('dialog', { name: 'Restore from a backup' });
  await said(/File made March 14, 2030/);
  expect(write).not.toHaveBeenCalled();
  await tap('Restore');
  await said(/^Restored:/);
  expect((await household(session)).vouchers).toHaveLength(2);
  await act(async () => within(sheet).getAllByRole('button', { name: 'Close' })[0]?.click());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(opener);
});

test('a damaged snapshot says where, and nothing changes', async () => {
  const { session, download: fetched } = server();
  const write = vi.spyOn(session.repository, 'restoreBackup');
  const damaged = snapshotOf();
  Object.assign(damaged.data.cards[0] as object, { openDate: 'soon' });
  fetched.mockResolvedValue(damaged);
  await open(session);
  await restore();
  await said('This snapshot can’t be restored. Nothing was changed.');
  expect(screen.getByRole('alert').textContent).toMatch(/Card 1, "openDate"/);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(write).not.toHaveBeenCalled();
});

test('a snapshot that isn’t a backup at all can’t be saved either', async () => {
  const { session, download: fetched } = server();
  fetched.mockResolvedValue({} as HouseholdBackup);
  await open(session);
  await download();
  await said('Something went wrong. Reload the app and try again.');
});

test('works by keyboard', async () => {
  vi.useRealTimers();
  await open(server().session);
  const user = userEvent.setup();
  await user.tab();
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    `Download the snapshot of ${NEWEST}`,
  );
  await user.tab();
  await user.keyboard('{Enter}');
  const sheet = await screen.findByRole('dialog', { name: 'Restore from a backup' });
  expect(sheet.contains(document.activeElement)).toBe(true);
  fireEvent(sheet, new Event('cancel', { cancelable: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    `Restore the snapshot of ${NEWEST}`,
  );
});

test('has no accessibility problems: the list, the empty list and an error', async () => {
  const { session, download: fetched } = server();
  fetched.mockRejectedValue(new ServiceError('offline', 'no'));
  const first = await open(session);
  await download();
  await noViolations();
  first.unmount();
  await open(server([]).session);
  await noViolations();
});
