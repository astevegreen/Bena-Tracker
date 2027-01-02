// What the shell does for the modules in it, seen with modules made for the test.
import '../ui/helpers.ts';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MountDefinition } from '../../src/mounts/types.ts';
import type { SettingsSection } from '../../src/settings/types.ts';
import { useToast } from '../../src/ui/index.ts';
import { catalogMock, freezeToday, openApp, testSession } from './session.tsx';

vi.mock('../../src/catalog/index.ts', () => catalogMock());
vi.mock('../../src/mounts/registry.ts', () => {
  const probe = (slot: MountDefinition['slot']): MountDefinition => ({
    id: slot,
    order: 10,
    slot,
    scope: 'always',
    Component: ({ tabId }) => <output data-testid={slot}>{tabId ?? 'none'}</output>,
  });
  return { mounts: [probe('banner'), probe('content-top'), probe('overlay')] };
});
let broken = true;
vi.mock('../../src/settings/registry.ts', () => {
  const section = (id: string, Component: SettingsSection['Component']): SettingsSection => ({
    id,
    order: 10,
    page: 'household',
    title: id,
    Component,
  });
  const Broken = () => {
    if (broken) throw new Error('broken');
    return <p>Mended</p>;
  };
  const Toasts = () => {
    const { show } = useToast();
    return (
      <button
        onClick={() => {
          show({ message: 'Logged' });
          show({ message: 'A new version is ready', durationMs: Infinity });
        }}
      >
        Say
      </button>
    );
  };
  return { settingsSections: [section('Broken', Broken), section('Toasts', Toasts)] };
});

beforeEach(() => {
  broken = true;
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const tap = (role: string, name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole(role, { name }));
  });
const tabs = () => screen.getAllByTestId(/banner|content-top|overlay/).map((m) => m.textContent);

test.each([
  ['/', 'today'],
  ['/tab/dining', 'dining'],
  ['/tab/no-such-tab', 'today'],
  ['/settings', 'none'],
])('at %s every mount knows that the tab on screen is %s', async (address, tab) => {
  openApp(address, testSession());
  await heading(tab === 'none' ? 'Settings' : tab === 'dining' ? 'Dining' : 'Today');
  expect(tabs()).toEqual([tab, tab, tab]);
});

test('on the sign-in screen there is no tab, whatever the address', async () => {
  let end: () => void = () => undefined;
  const onEnd = (listener: () => void) => {
    end = listener;
    return () => undefined;
  };
  openApp('/tab/dining', testSession(undefined, { onEnd }));
  expect(tabs()).toEqual(['none', 'none']);
  await heading('Dining');
  act(() => {
    end();
  });
  await heading('Bena-Tracker');
  expect(tabs()).toEqual(['none', 'none']);
});

test('a settings section that fails leaves the others, and works again after going back', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  openApp('/settings', testSession());
  await heading('Settings');
  await tap('link', 'Household and mode');
  expect(screen.getByText('Broken can’t be shown')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Say' })).toBeDefined();
  broken = false;
  await tap('button', 'Try again');
  expect(screen.getByText('Mended')).toBeDefined();
});

test('toasts about the session end with it, and one that stays until dismissed stays', async () => {
  let end: () => void = () => undefined;
  const onEnd = (listener: () => void) => {
    end = listener;
    return () => undefined;
  };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  openApp('/settings/household', testSession(undefined, { onEnd }));
  await heading('Settings');
  await tap('button', 'Say');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  act(() => {
    end();
  });
  await heading('Bena-Tracker');
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'A new version is ready',
  ]);
});
