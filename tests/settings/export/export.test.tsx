import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import section from '../../../src/settings/sections/export/index.tsx';
import { freezeToday } from '../../app/session.tsx';
import { show, tap } from '../household/show.tsx';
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

const phone = (share: () => Promise<void>, extra = {}) =>
  vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn(share), ...extra });

const said = (words: string | RegExp) =>
  waitFor(() => expect(screen.getByText(words)).toBeDefined());

test('says that the files are private', async () => {
  await show(section);
  expect(screen.getByText(/your household’s private data/)).toBeDefined();
});

test('downloads the backup where the browser can’t share files', async () => {
  await show(section);
  await tap('Back up everything');
  await said('bena-tracker-backup-2030-03-15.json is in your downloads.');
  expect(downloads.map((d) => d.name)).toEqual(['bena-tracker-backup-2030-03-15.json']);
  expect(JSON.parse(await (downloads[0]?.file as Blob).text())).toMatchObject({
    schemaVersion: 1,
    data: { settings: { name: 'Example household' } },
  });
});

test('shares the claims where it can', async () => {
  phone(() => Promise.resolve());
  await show(section);
  await tap('Claims for a spreadsheet');
  await said('Shared bena-tracker-claims-2030-03-15.csv.');
  expect(downloads).toEqual([]);
  expect(screen.getByRole('button', { name: 'Download instead' })).toBeDefined();
});

test('offers another tap when sharing fails', async () => {
  let fails = true;
  phone(() =>
    fails ? Promise.reject(new DOMException('late', 'NotAllowedError')) : Promise.resolve(),
  );
  await show(section);
  await tap('Back up everything');
  await said(/is ready\. Tap Share to save it\./);
  fails = false;
  await tap('Share');
  await said(/^Shared /);
});

test('keeps the file at hand when the share sheet is closed', async () => {
  phone(() => Promise.reject(new DOMException('no', 'AbortError')));
  await show(section);
  await tap('Back up everything');
  await said(/^Not shared\./);
  await tap('Download instead');
  expect(downloads).toHaveLength(1);
});

test('downloads JSON on Chromium, which refuses to share it', async () => {
  phone(() => Promise.resolve(), { userAgentData: {} });
  await show(section);
  await tap('Back up everything');
  await said(/is in your downloads/);
  expect(downloads).toHaveLength(1);
});

test('says when the file can’t be made', async () => {
  const { session } = await show(section);
  vi.spyOn(session.repository, 'exportBackup').mockRejectedValue(new Error('offline'));
  await act(async () => screen.getByRole('button', { name: 'Back up everything' }).click());
  await said('The file couldn’t be made. Try again.');
});
