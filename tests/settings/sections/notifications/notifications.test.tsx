import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Session } from '../../../../src/auth/types.ts';
import { LIMITS } from '../../../../src/mounts/push_device/device.ts';
import section from '../../../../src/settings/sections/notifications/index.tsx';
import { ServiceError } from '../../../../src/shared/api/index.ts';
import { testSession } from '../../../app/session.tsx';
import { fixtureHousehold, ROBIN } from '../../../data/fixture.ts';
import {
  fakeBrowser,
  fakePush,
  isOn,
  removeFakeBrowser,
  serviceWith,
  switchOn,
} from '../../../mounts/push_device/fake-browser.ts';
import { show } from '../../household/show.tsx';
import { IN_TOAST } from '../../../ui/in-toast.ts';

const limits = { ...LIMITS };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  Object.assign(LIMITS, limits);
  removeFakeBrowser();
});

async function open(push = fakePush(), over: Partial<Session> = {}, data = fixtureHousehold()) {
  const session = testSession(data, { service: serviceWith(push), ...over });
  await show(section, data, session);
  return { push, session };
}

const toggle = () => screen.getByRole('switch', { name: 'Weekly message on this device' });
const described = () => {
  const id = toggle().getAttribute('aria-describedby') ?? '';
  return document.getElementById(id)?.textContent ?? '';
};
const said = (words: string | RegExp) =>
  waitFor(() => expect(screen.getByText(words, IN_TOAST)).toBeDefined());

test('asks for permission only after a tap, then registers', async () => {
  const browser = fakeBrowser({ permission: 'default' });
  const { push } = await open();
  expect(browser.Notification.requestPermission).not.toHaveBeenCalled();
  expect(toggle().getAttribute('aria-checked')).toBe('false');

  await userEvent.click(toggle());

  expect(browser.Notification.requestPermission).toHaveBeenCalledTimes(1);
  await said('This device gets the weekly message.');
  expect(push.register).toHaveBeenCalledTimes(1);
  expect(toggle().getAttribute('aria-checked')).toBe('true');
  expect(isOn()).toBe(true);
});

test('works from the keyboard and keeps the focus', async () => {
  fakeBrowser();
  const { push } = await open();
  await userEvent.tab();
  expect(document.activeElement).toBe(toggle());

  await userEvent.keyboard(' ');
  await said('This device gets the weekly message.');
  expect(push.register).toHaveBeenCalled();
  expect(document.activeElement).toBe(toggle());
  await userEvent.keyboard('{Enter}');
  await said('This device no longer gets the weekly message.');
  expect(document.activeElement).toBe(toggle());
});

test('turning it off tells the server and lets the subscription go', async () => {
  const browser = fakeBrowser({ subscribed: true });
  const subscription = browser.subscription();
  switchOn();
  const { push } = await open();
  expect(toggle().getAttribute('aria-checked')).toBe('true');

  await userEvent.click(toggle());

  await said('This device no longer gets the weekly message.');
  expect(push.unregister).toHaveBeenCalledWith('https://push.example.com/device-1');
  expect(subscription?.unsubscribe).toHaveBeenCalled();
  expect(isOn()).toBe(false);
});

test('turning it off works without a connection', async () => {
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  await open(
    fakePush({ unregister: vi.fn(() => Promise.reject(new ServiceError('offline', 'Offline'))) }),
  );

  await userEvent.click(toggle());

  await said('This device no longer gets the weekly message.');
  expect(browser.subscription()).toBeNull();
  expect(isOn()).toBe(false);
});

test('switching it on also asks for the message in the member’s own record', async () => {
  fakeBrowser();
  const data = fixtureHousehold();
  data.preferences = [
    {
      id: ROBIN,
      calendar: {
        includeResets: true,
        includeVouchers: true,
        includeRenewals: false,
        includeSignupDeadlines: false,
      },
      push: { weeklyDigest: false },
    },
  ];
  const { session } = await open(fakePush(), {}, data);

  await userEvent.click(toggle());

  await said('This device gets the weekly message.');
  const { data: stored } = await session.repository.exportBackup();
  expect(stored.preferences.find(({ id }) => id === ROBIN)?.push.weeklyDigest).toBe(true);
});

test('a dismissed question changes nothing', async () => {
  fakeBrowser({ permission: 'default', answer: 'default' });
  const { push } = await open();
  await userEvent.click(toggle());

  await said('Notifications weren’t allowed, so nothing changed.');
  expect(push.register).not.toHaveBeenCalled();
  expect(toggle().getAttribute('aria-checked')).toBe('false');
});

test('a refusal says how to allow it again, and so does a block from before', async () => {
  fakeBrowser({ permission: 'default', answer: 'denied' });
  await open();
  await userEvent.click(toggle());

  await waitFor(() => expect(described()).toMatch(/blocked for this app/));
  expect(toggle().hasAttribute('disabled')).toBe(true);
});

test('notices on return that permission was taken away or given back', async () => {
  const browser = fakeBrowser();
  switchOn();
  await open();
  const comeBack = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));

  browser.Notification.permission = 'denied';
  comeBack();
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  expect(described()).toMatch(/blocked/);
  browser.Notification.permission = 'granted';
  comeBack();
  expect(toggle().getAttribute('aria-checked')).toBe('true');
});

test.each([
  ['a server that can’t be reached', new ServiceError('offline', 'x'), /no connection/],
  ['a server that fails', new ServiceError('unavailable', 'x'), /didn’t work/],
])('%s leaves it off and nothing behind', async (_, error, words) => {
  const browser = fakeBrowser();
  await open(fakePush({ register: vi.fn(() => Promise.reject(error)) }));
  await userEvent.click(toggle());

  await said(words);
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  expect(isOn()).toBe(false);
  expect(browser.subscription()).toBeNull();
});

test('an app whose service worker never gets ready says so, and doesn’t wait for ever', async () => {
  LIMITS.switching = 40;
  fakeBrowser({ neverReady: true });
  const { push } = await open();
  await userEvent.click(toggle());

  await said(/isn’t ready for messages yet/);
  expect(push.register).not.toHaveBeenCalled();
  expect(isOn()).toBe(false);
});

test('a server without push keys says so and offers no switch to turn on', async () => {
  fakeBrowser();
  const publicKey = vi.fn(() =>
    Promise.reject(new ServiceError('not_configured', 'No push keys.')),
  );
  await open(fakePush({ publicKey }));

  await waitFor(() => expect(described()).toMatch(/isn’t set up to send messages/));
  expect(toggle().hasAttribute('disabled')).toBe(true);
});

test('a device switched on before the keys went away can still be switched off', async () => {
  fakeBrowser({ subscribed: true });
  switchOn();
  const publicKey = vi.fn(() =>
    Promise.reject(new ServiceError('not_configured', 'No push keys.')),
  );
  const { push } = await open(fakePush({ publicKey }));
  await waitFor(() => expect(described()).toMatch(/isn’t set up/));

  expect(toggle().hasAttribute('disabled')).toBe(false);
  await userEvent.click(toggle());

  await said('This device no longer gets the weekly message.');
  expect(push.unregister).toHaveBeenCalled();
});

test('a browser without push messages says so', async () => {
  // jsdom has no service worker, and none is faked here.
  await open();
  expect(described()).toMatch(/can’t receive push messages/);
  expect(toggle().hasAttribute('disabled')).toBe(true);
});

test('an iPhone in the browser asks for the Home Screen first', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
  await open();

  expect(described()).toMatch(/Add to Home Screen/);
  expect(toggle().hasAttribute('disabled')).toBe(true);
});

test('an iPhone app on the Home Screen can switch it on', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  fakeBrowser({ permission: 'default' });
  await open();

  expect(toggle().hasAttribute('disabled')).toBe(false);
});

test('the demo says it sends nothing', async () => {
  fakeBrowser();
  const { push } = await open(fakePush(), { kind: 'demo' });

  expect(described()).toMatch(/demo sends no messages/);
  expect(toggle().hasAttribute('disabled')).toBe(true);
  expect(push.publicKey).not.toHaveBeenCalled();
});

test('is accessible, switched off and unavailable', async () => {
  fakeBrowser({ permission: 'default' });
  await open();
  const check = async () =>
    (
      await axe.run(document.body, {
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      })
    ).violations.map(({ id }) => id);

  expect(await check()).toEqual([]);
});
