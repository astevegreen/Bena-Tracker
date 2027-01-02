import '../../ui/helpers.ts';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { catalogMock, freezeToday, openApp, testSession } from '../../app/session.tsx';
import { IN_TOAST } from '../../ui/in-toast.ts';

vi.mock('../../../src/catalog/index.ts', () => catalogMock());

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const today = () => screen.findByRole('heading', { level: 1, name: 'Today' });

test('the demo says it is made up, starts over on Reset, and leads to signing in', async () => {
  const reset = vi.fn(() => Promise.resolve());
  openApp('/', testSession(undefined, { kind: 'demo', reset }));
  await today();
  expect(screen.getByRole('complementary', { name: 'Demo' }).textContent).toContain('made up');
  await tap('Reset');
  expect(reset).toHaveBeenCalledOnce();
  expect(screen.getByText('The demo starts over', IN_TOAST)).toBeDefined();
  await tap('Sign in');
  expect(await screen.findByRole('heading', { level: 1, name: 'Bena-Tracker' })).toBeDefined();
});

test('a reset that fails says so', async () => {
  const reset = () => Promise.reject(new Error('no storage'));
  openApp('/', testSession(undefined, { kind: 'demo', reset }));
  await today();
  await tap('Reset');
  expect(screen.getByText('The demo could not be reset', IN_TOAST)).toBeDefined();
});

test('a real household has no demo strip', async () => {
  openApp('/', testSession());
  await today();
  expect(screen.queryByRole('complementary', { name: 'Demo' })).toBeNull();
});
