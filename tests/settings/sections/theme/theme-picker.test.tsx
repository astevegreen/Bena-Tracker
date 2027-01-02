import '../../../ui/helpers.ts';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MemberPreferences } from '../../../../src/shared/domain/index.ts';
import { openApp, testSession, type TestSession } from '../../../app/session.tsx';
import { IN_TOAST } from '../../../ui/in-toast.ts';

vi.mock('../../../../src/catalog/index.ts', async () =>
  (await import('../../../app/session.tsx')).catalogMock(),
);

const pageTheme = () => document.documentElement.dataset.theme;

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const stored = (session: TestSession) =>
  new Promise<MemberPreferences>((resolve) => {
    const stop = session.repository.preferences.watch((value) => {
      resolve(value);
      queueMicrotask(() => stop());
    });
  });

async function openPicker(session = testSession()) {
  openApp('/settings/appearance', session);
  const group = await screen.findByRole('group', { name: 'Theme' });
  const radio = (name: string) => within(group).getByRole<HTMLInputElement>('radio', { name });
  return { session, group, radio };
}

test('it lists every theme in order and marks the default for someone who picked nothing', async () => {
  const { group, radio } = await openPicker();
  const names = within(group)
    .getAllByRole<HTMLInputElement>('radio')
    .map((input) => input.value);
  expect(names).toEqual(['ledger-light', 'obsidian', 'spiced-ochre']);
  expect(radio('Ledger Light').checked).toBe(true);
  expect(radio('Obsidian').checked).toBe(false);
  expect(radio('Spiced Ochre').checked).toBe(false);
});

test('each preview is drawn in its own theme', async () => {
  const { group } = await openPicker();
  const previews = [...group.querySelectorAll<HTMLElement>('[data-theme]')];
  expect(previews.map((preview) => preview.dataset.theme)).toEqual([
    'ledger-light',
    'obsidian',
    'spiced-ochre',
  ]);
  expect(previews[1]?.style.getPropertyValue('--t-canvas')).toBe('#101216');
});

test('an unknown stored id counts as the default', async () => {
  const session = testSession();
  await session.repository.preferences.patch({ themeId: 'gone' });
  const { radio } = await openPicker(session);
  expect(radio('Ledger Light').checked).toBe(true);
  expect(pageTheme()).toBe('ledger-light');
});

test('a tap themes the page, saves, and leaves the other preferences alone', async () => {
  const user = userEvent.setup();
  const session = testSession();
  await session.repository.preferences.patch({ push: { weeklyDigest: false } });
  const before = await stored(session);
  const { radio } = await openPicker(session);

  await user.click(radio('Obsidian'));

  expect(pageTheme()).toBe('obsidian');
  expect(radio('Obsidian').checked).toBe(true);
  expect(await stored(session)).toEqual({ ...before, themeId: 'obsidian' });
  expect(localStorage.getItem('bena:theme')).toBe('obsidian');
});

test('it does not wait for the save, nor flicker back while it is pending', async () => {
  const user = userEvent.setup();
  const session = testSession();
  let finish = () => {};
  vi.spyOn(session.repository.preferences, 'patch').mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const { radio } = await openPicker(session);

  await user.click(radio('Spiced Ochre'));

  expect(pageTheme()).toBe('spiced-ochre');
  expect(radio('Spiced Ochre').checked).toBe(true);
  await act(async () => finish());
});

test('a refused save goes back to the stored theme and says so', async () => {
  const user = userEvent.setup();
  const session = testSession();
  await session.repository.preferences.patch({ themeId: 'spiced-ochre' });
  vi.spyOn(session.repository.preferences, 'patch').mockRejectedValue(new Error('refused'));
  const { radio } = await openPicker(session);

  await user.click(radio('Obsidian'));

  expect(
    await screen.findByText(/couldn’t be saved, so it’s back to Spiced Ochre/, IN_TOAST),
  ).toBeDefined();
  expect(pageTheme()).toBe('spiced-ochre');
  expect(radio('Spiced Ochre').checked).toBe(true);
  expect(localStorage.getItem('bena:theme')).toBe('spiced-ochre');
});

test('a refusal of an older choice does not undo the newer one', async () => {
  const user = userEvent.setup();
  const session = testSession();
  let refuse = () => {};
  const patch = vi.spyOn(session.repository.preferences, 'patch');
  patch.mockReturnValueOnce(
    new Promise<void>((_, reject) => {
      refuse = () => reject(new Error('refused'));
    }),
  );
  const { radio } = await openPicker(session);

  await user.click(radio('Obsidian'));
  await user.click(radio('Spiced Ochre'));
  await act(async () => refuse());

  expect(pageTheme()).toBe('spiced-ochre');
  expect(radio('Spiced Ochre').checked).toBe(true);
  expect(screen.queryByText(/couldn’t be saved/)).toBeNull();
});

test('a refused save still goes back when the stored theme can’t be read again', async () => {
  const user = userEvent.setup();
  const session = testSession();
  await session.repository.preferences.patch({ themeId: 'spiced-ochre' });
  const { preferences } = session.repository;
  const { radio } = await openPicker(session);
  vi.spyOn(preferences, 'patch').mockRejectedValue(new Error('refused'));
  vi.spyOn(preferences, 'watch').mockImplementation((_, onError) => {
    onError?.(new Error('no access'));
    return () => undefined;
  });

  await user.click(radio('Obsidian'));

  expect(
    await screen.findByText(/couldn’t be saved, so it’s back to Spiced Ochre/, IN_TOAST),
  ).toBeDefined();
  expect(pageTheme()).toBe('spiced-ochre');
});

test('a tap while the stored theme is being read again wins', async () => {
  const user = userEvent.setup();
  const session = testSession();
  const { preferences } = session.repository;
  const { radio } = await openPicker(session);
  const patch = vi.spyOn(preferences, 'patch');
  patch.mockRejectedValueOnce(new Error('refused'));
  let answer = () => {};
  vi.spyOn(preferences, 'watch').mockImplementationOnce((onValue) => {
    answer = () => onValue({ themeId: 'ledger-light' } as Parameters<typeof onValue>[0]);
    return () => undefined;
  });

  await user.click(radio('Obsidian'));
  await user.click(radio('Spiced Ochre'));
  await act(async () => answer());

  expect(pageTheme()).toBe('spiced-ochre');
  expect(screen.queryByText(/couldn’t be saved/)).toBeNull();
});

test('the keyboard moves through the themes and chooses', async () => {
  const user = userEvent.setup();
  const { radio } = await openPicker();

  act(() => radio('Ledger Light').focus());
  await user.keyboard('{ArrowDown}');

  expect(document.activeElement).toBe(radio('Obsidian'));
  expect(radio('Obsidian').checked).toBe(true);
  expect(pageTheme()).toBe('obsidian');
});

test('it has no accessibility problems', async () => {
  await openPicker();
  const result = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(result.violations).toEqual([]);
});
