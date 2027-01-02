import '../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import { signInMethods } from '../../src/auth/registry.ts';
import { DEFAULT_LAYOUT } from '../../src/shared/domain/index.ts';
import { loadCatalog } from '../../src/catalog/index.ts';
import { catalogMock, freezeToday, openApp, testMethod, testSession } from './session.tsx';
import { IN_TOAST } from '../ui/in-toast.ts';

vi.mock('../../src/catalog/index.ts', () => ({
  loadCatalog: vi.fn(() => catalogMock().loadCatalog()),
}));

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  history.replaceState(null, '', '/');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const tap = (role: string, name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole(role, { name }));
  });

describe('without a session', () => {
  test('the sign-in screen has the app’s name and a button for each way in', async () => {
    render(<App />);
    expect(await heading('Bena-Tracker')).toBeDefined();
    const buttons = screen.getAllByRole('button').map((button) => button.textContent);
    expect(buttons).toEqual(signInMethods.map((method) => method.label));
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  test('a tap signs in, and the address the person came for opens', async () => {
    history.replaceState(null, '', '/tab/dining');
    render(<App methods={[testMethod(testSession(), { resumes: false })]} />);
    await heading('Bena-Tracker');
    await tap('button', 'Sign in for the test');
    expect(await heading('Dining')).toBeDefined();
  });

  test('a way in that fails says so, and can be tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const signIn = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(testSession());
    render(<App methods={[testMethod(testSession(), { resumes: false, signIn })]} />);
    await heading('Bena-Tracker');
    await tap('button', 'Sign in for the test');
    expect(screen.getByRole('alert').textContent).toContain('That didn’t work');
    await tap('button', 'Sign in for the test');
    expect(await heading('Today')).toBeDefined();
  });

  test('someone who changes their mind stays on the sign-in screen', async () => {
    const signIn = () => Promise.resolve(null);
    render(<App methods={[testMethod(testSession(), { resumes: false, signIn })]} />);
    await heading('Bena-Tracker');
    await tap('button', 'Sign in for the test');
    expect(await heading('Bena-Tracker')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toBe('');
  });
});

describe('with a session', () => {
  test('there are five tabs, and each opens, though most widgets are not built yet', async () => {
    openApp('/', testSession());
    await heading('Today');
    const tabs = within(screen.getByRole('navigation', { name: 'Tabs' }));
    expect(tabs.getAllByRole('link').map((link) => link.textContent)).toEqual(
      DEFAULT_LAYOUT.tabs.map((tab) => tab.label),
    );
    for (const { label, id } of DEFAULT_LAYOUT.tabs) {
      await tap('link', label);
      expect(await heading(label)).toBeDefined();
      expect(location.pathname).toBe(`/tab/${id}`);
      expect(screen.getByRole('link', { name: label }).getAttribute('aria-current')).toBe('page');
      expect(document.title).toBe(`${label} · Bena-Tracker`);
    }
  });

  test('a member’s own layout replaces the default one', async () => {
    const session = testSession();
    await session.repository.preferences.patch({
      layout: { tabs: [{ id: 'mine', label: 'Mine', widgets: [] }] },
    });
    openApp('/tab/today', session);
    expect(await heading('Mine')).toBeDefined();
    expect(screen.getByText('Nothing in Mine yet')).toBeDefined();
  });

  test('an address that names nothing opens the first tab', async () => {
    openApp('/no/such/place', testSession());
    expect(await heading('Today')).toBeDefined();
  });

  test('Settings opens from the header, lists its pages, and goes back', async () => {
    openApp('/', testSession());
    await heading('Today');
    await tap('link', 'Settings');
    await heading('Settings');
    await tap('link', 'Household and mode');
    expect(screen.getByText('You are Robin.')).toBeDefined();
    await tap('button', 'Back');
    await waitFor(() => expect(location.pathname).toBe('/settings'));
    await tap('button', 'Back');
    expect(await heading('Today')).toBeDefined();
  });

  test('a Settings page opened directly goes back to the list, then to the app', async () => {
    openApp('/settings/household', testSession());
    await heading('Settings');
    await tap('button', 'Back');
    expect(location.pathname).toBe('/settings');
    await tap('button', 'Back');
    expect(await heading('Today')).toBeDefined();
  });

  test('signing out closes the session and shows the sign-in screen at the start address', async () => {
    const signOut = vi.fn(() => Promise.resolve());
    openApp('/settings/household?demo=1', testSession(undefined, { signOut }));
    await heading('Settings');
    await tap('button', 'Sign out');
    expect(await heading('Bena-Tracker')).toBeDefined();
    expect(signOut).toHaveBeenCalledOnce();
    expect(location.pathname + location.search).toBe('/');
  });

  test('a sign-out that fails says so, and the person is still signed in', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const signOut = () => Promise.reject(new Error('offline'));
    openApp('/settings/household', testSession(undefined, { signOut }));
    await heading('Settings');
    await tap('button', 'Sign out');
    expect(screen.getByText('That didn’t work. You are still signed in.', IN_TOAST)).toBeDefined();
    expect(await heading('Settings')).toBeDefined();
  });

  test('a new screen starts at its heading when the link that led to it is gone', async () => {
    openApp('/', testSession());
    await heading('Today');
    const follow = async (name: string) => {
      screen.getByRole('link', { name }).focus();
      await tap('link', name);
    };
    await follow('Settings');
    expect(document.activeElement).toBe(await heading('Settings'));
    await follow('Household and mode');
    expect(document.activeElement).toBe(await heading('Settings'));
  });

  test('a tab keeps the focus on the tab bar', async () => {
    openApp('/', testSession());
    await heading('Today');
    const tab = screen.getByRole('link', { name: 'Dining' });
    tab.focus();
    await tap('link', 'Dining');
    await heading('Dining');
    expect(document.activeElement).toBe(tab);
  });

  test('a session that ends by itself leads to the sign-in screen', async () => {
    let end: () => void = () => undefined;
    const onEnd = (listener: () => void) => {
      end = listener;
      return () => undefined;
    };
    openApp('/', testSession(undefined, { onEnd }));
    await heading('Today');
    act(() => {
      end();
    });
    expect(await heading('Bena-Tracker')).toBeDefined();
  });
});

test('a start that fails leaves the sign-in screen, not a blank page', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const resume = () => Promise.reject(new Error('broken'));
  render(<App methods={[testMethod(testSession(), { resume })]} />);
  expect(await heading('Bena-Tracker')).toBeDefined();
  expect(error).toHaveBeenCalled();
});

test('without the catalog the app does not open, and the session is let go but not signed out', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(loadCatalog).mockRejectedValueOnce(new Error('offline'));
  const signOut = vi.fn(() => Promise.resolve());
  const session = testSession(undefined, { signOut });
  const close = vi.spyOn(session.repository, 'close');
  openApp('/', session);
  expect(await heading('Bena-Tracker')).toBeDefined();
  expect(close).toHaveBeenCalledOnce();
  expect(signOut).not.toHaveBeenCalled();
});
