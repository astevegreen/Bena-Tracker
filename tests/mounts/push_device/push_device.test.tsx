import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/app/app.tsx';
import { navigate } from '../../../src/app/router.ts';
import { SessionNotice, tellNobodySignedIn, type Session } from '../../../src/auth/types.ts';
import { leaveDevice, LIMITS, turnOn } from '../../../src/mounts/push_device/device.ts';
import { ServiceError } from '../../../src/shared/api/index.ts';
import { openApp, testMethod, testSession } from '../../app/session.tsx';
import {
  fakeBrowser,
  fakePush,
  isOn,
  removeFakeBrowser,
  SERVER_KEY,
  serviceWith,
  switchOn,
} from './fake-browser.ts';
import { IN_TOAST } from '../../ui/in-toast.ts';

vi.mock('../../../src/catalog/index.ts', async () =>
  (await import('../../app/session.tsx')).catalogMock(),
);

const limits = { ...LIMITS };

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  Object.assign(LIMITS, limits);
  removeFakeBrowser();
});

/** The app over a made-up session whose server takes registrations. Waits for the first screen. */
async function open(
  push = fakePush(),
  over: Partial<Session> = {},
  address = '/settings/household',
) {
  const session = testSession(undefined, { service: serviceWith(push), ...over });
  const view = openApp(address, session);
  await screen.findByRole('button', { name: /Sign out|Leave the demo/ });
  return { ...view, push, session };
}

const signOutButton = () => screen.getByRole('button', { name: 'Sign out' });
const signedOut = () => screen.findByRole('button', { name: 'Sign in for the test' });
const idle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

test('registers again at a start, without asking anything', async () => {
  const browser = fakeBrowser();
  switchOn();
  const { push } = await open();

  await waitFor(() => expect(push.register).toHaveBeenCalledTimes(1));
  expect(push.register).toHaveBeenCalledWith({
    endpoint: 'https://push.example.com/device-1',
    keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
  });
  expect(browser.Notification.requestPermission).not.toHaveBeenCalled();
});

test('keeps a subscription made for the server’s key, and replaces one made for another', async () => {
  const kept = fakeBrowser({ subscribed: true });
  switchOn();
  const first = await open();
  await waitFor(() => expect(first.push.register).toHaveBeenCalled());
  expect(kept.pushManager.subscribe).not.toHaveBeenCalled();
  cleanup();
  removeFakeBrowser();

  const changed = fakeBrowser({ subscribed: true, serverKeyBytes: [9, 9] });
  const old = changed.subscription();
  const second = await open();
  await waitFor(() => expect(second.push.register).toHaveBeenCalled());
  expect(old?.unsubscribe).toHaveBeenCalled();
  expect(changed.pushManager.subscribe).toHaveBeenCalledTimes(1);
});

test.each([
  ['permission was never given', 'default', true],
  ['permission is blocked', 'denied', true],
] as const)('registers nothing when %s', async (_, permission, on) => {
  const browser = fakeBrowser({ permission });
  if (on) switchOn();
  const { push } = await open();
  await idle();

  expect(push.publicKey).not.toHaveBeenCalled();
  expect(push.register).not.toHaveBeenCalled();
  expect(browser.Notification.requestPermission).not.toHaveBeenCalled();
});

test('with the switch off, what the browser still holds is taken away', async () => {
  const browser = fakeBrowser({ subscribed: true });
  const { push } = await open();

  await waitFor(() => expect(browser.subscription()).toBeNull());
  expect(push.unregister).toHaveBeenCalledWith('https://push.example.com/device-1');
  expect(push.register).not.toHaveBeenCalled();
});

/** The app at a start that ends without a session, as `resume` says. */
function startWithout(resume: () => Promise<null>) {
  history.replaceState(null, '', '/');
  render(<App methods={[{ ...testMethod(testSession()), resume }]} />);
  return signedOut();
}

test('a start that finds nobody signed in leaves the browser without a subscription', async () => {
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  await startWithout(() => {
    tellNobodySignedIn();
    return Promise.resolve(null);
  });

  await waitFor(() => expect(browser.subscription()).toBeNull());
  // The switch stays, so the next sign-in registers again.
  expect(isOn()).toBe(true);
});

test('a start that fails leaves the subscription of whoever is signed in', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  await startWithout(() => Promise.reject(new Error('The catalog didn’t load')));
  await idle();

  expect(browser.subscription()).not.toBeNull();
});

test('leaving the demo leaves a real subscription alone', async () => {
  const browser = fakeBrowser({ subscribed: true });
  await open(fakePush(), { kind: 'demo', signOut: () => Promise.resolve() });

  await userEvent.click(screen.getByRole('button', { name: 'Leave the demo' }));
  await signedOut();
  await idle();

  expect(browser.subscription()).not.toBeNull();
});

/** A session whose end the test can tell, as another tab's sign-out does. */
function endable() {
  const listeners: (() => void)[] = [];
  return {
    onEnd: (listener: () => void) => {
      listeners.push(listener);
      return () => undefined;
    },
    end: () => listeners.forEach((listener) => listener()),
  };
}

/** What the browser holds once someone else has switched it on. */
async function replaceSubscription(browser: ReturnType<typeof fakeBrowser>) {
  await browser.subscription()?.unsubscribe();
  await browser.pushManager.subscribe({ applicationServerKey: Uint8Array.from([1, 2, 3, 4]) });
  return browser.subscription();
}

test('a sign-out heard late leaves the subscription of the next person', async () => {
  const browser = fakeBrowser();
  switchOn();
  const { end, onEnd } = endable();
  const { push } = await open(fakePush(), { onEnd });
  await waitFor(() => expect(push.register).toHaveBeenCalled());
  const theirs = await replaceSubscription(browser);

  act(end);
  await signedOut();
  await idle();

  expect(browser.subscription()).toBe(theirs);
});

/** The signed-in member as another tab of theirs would switch it on, with a session of its own. */
async function turnOnElsewhere({ repository }: Session) {
  const { householdId, memberId } = repository;
  await turnOn(fakePush(), { householdId, memberId });
}

test('a session that ends takes along what another tab of the member subscribed', async () => {
  const browser = fakeBrowser();
  const { end, onEnd } = endable();
  const { session } = await open(fakePush(), { onEnd });
  await idle();
  await turnOnElsewhere(session);
  expect(browser.subscription()).not.toBeNull();

  act(end);

  await waitFor(() => expect(browser.subscription()).toBeNull());
});

test('a sign-out heard late leaves what the same person switched on since', async () => {
  const browser = fakeBrowser();
  switchOn();
  const { end, onEnd } = endable();
  const { push, session } = await open(fakePush(), { onEnd });
  await waitFor(() => expect(push.register).toHaveBeenCalled());
  const { householdId, memberId } = session.repository;
  await leaveDevice(fakePush(), { householdId, memberId });
  await turnOnElsewhere(session);
  const theirs = browser.subscription();

  act(end);
  await signedOut();
  await idle();

  expect(browser.subscription()).toBe(theirs);
});

test('a switch overtaken by a sign-out that is cancelled still counts', async () => {
  fakeBrowser();
  let answer!: () => void;
  const register = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
  const push = fakePush({ register });
  let stay!: (error: Error) => void;
  const signOut = vi.fn(() => new Promise<void>((_, reject) => (stay = reject)));
  const { session } = await open(push, { signOut });
  const patch = vi.spyOn(session.repository.preferences, 'patch');
  await flipSwitch();
  await waitFor(() => expect(push.register).toHaveBeenCalledTimes(1));
  act(() => navigate('/settings/household'));
  await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(signOut).toHaveBeenCalled());
  await act(async () => answer());
  await idle();
  register.mockImplementation(() => Promise.resolve());

  await act(async () => stay(new SessionNotice('You are still signed in.')));

  await waitFor(() => expect(patch).toHaveBeenCalledWith({ push: { weeklyDigest: true } }));
});

test('a sign-out cancelled after the session ended anyway registers nothing', async () => {
  const browser = fakeBrowser();
  switchOn();
  const { end, onEnd } = endable();
  const signOut = () => {
    end();
    return Promise.reject(new SessionNotice('You are still signed in.'));
  };
  const { push } = await open(fakePush(), { onEnd, signOut });
  await waitFor(() => expect(push.register).toHaveBeenCalledTimes(1));

  await userEvent.click(signOutButton());
  await signedOut();
  await idle();

  expect(push.register).toHaveBeenCalledTimes(1);
  expect(browser.subscription()).toBeNull();
});

const DEVICE_SWITCH = { name: 'Weekly message on this device' };
const GETS_IT = 'This device gets the weekly message.';
const NOT_ALLOWED = /weren’t allowed/;

async function flipSwitch() {
  act(() => navigate('/settings/notifications'));
  await userEvent.click(await screen.findByRole('switch', DEVICE_SWITCH));
}

async function signOutFromSettings() {
  act(() => navigate('/settings/household'));
  await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
  await signedOut();
}

test('a switch that fails leaves the subscription of the next person', async () => {
  const browser = fakeBrowser();
  let theirs: unknown;
  const push = fakePush({
    register: vi.fn(async () => {
      theirs = await replaceSubscription(browser);
      throw new ServiceError('offline', 'Offline');
    }),
  });
  await open(push);

  await flipSwitch();

  await waitFor(() => expect(push.register).toHaveBeenCalled());
  await idle();
  expect(browser.subscription()).toBe(theirs);
});

test('a switch overtaken by signing out says nothing and writes nothing', async () => {
  fakeBrowser();
  let answer!: () => void;
  const push = fakePush({
    register: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
  });
  const { session } = await open(push);
  const patch = vi.spyOn(session.repository.preferences, 'patch');
  await flipSwitch();
  await waitFor(() => expect(push.register).toHaveBeenCalled());

  await signOutFromSettings();
  await act(async () => answer());
  await idle();

  expect(screen.queryByText(GETS_IT)).toBeNull();
  expect(patch).not.toHaveBeenCalled();
});

test.each(['granted', 'denied'] as const)(
  'a permission %s after signing out does nothing',
  async (answer) => {
    const browser = fakeBrowser({ permission: 'default' });
    let allow!: () => void;
    browser.Notification.requestPermission.mockImplementation(
      () =>
        new Promise((resolve) => {
          allow = () => {
            browser.Notification.permission = answer;
            resolve(answer);
          };
        }),
    );
    const { push } = await open();
    await flipSwitch();
    await signOutFromSettings();

    await act(async () => allow());
    await idle();

    expect(push.register).not.toHaveBeenCalled();
    expect(browser.pushManager.subscribe).not.toHaveBeenCalled();
    expect(isOn()).toBe(false);
    expect(screen.queryByText(NOT_ALLOWED)).toBeNull();
  },
);

test('a registration left over from the person before doesn’t register them again', async () => {
  fakeBrowser();
  switchOn();
  let answer!: (key: string) => void;
  const before = fakePush({
    publicKey: vi.fn(() => new Promise<string>((resolve) => (answer = resolve))),
  });
  await open(before);
  await waitFor(() => expect(before.publicKey).toHaveBeenCalled());
  await userEvent.click(signOutButton());
  await signedOut();
  cleanup();
  // The next session, whose own start must not bring the old one back.
  const { push } = await open();
  await waitFor(() => expect(push.register).toHaveBeenCalled());

  await act(async () => answer(SERVER_KEY));
  await idle();

  expect(before.register).not.toHaveBeenCalled();
});

test('two taps on sign out are one sign-out', async () => {
  fakeBrowser();
  let finish!: () => void;
  const signOut = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  await open(fakePush(), { signOut });

  await userEvent.click(signOutButton());
  await userEvent.click(signOutButton());
  await waitFor(() => expect(signOut).toHaveBeenCalled());
  await act(async () => finish());
  await signedOut();

  expect(signOut).toHaveBeenCalledTimes(1);
});

test('the demo registers nothing and leaves a real subscription alone', async () => {
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  const signOut = vi.fn(() => Promise.resolve());
  const { push } = await open(fakePush(), { kind: 'demo', signOut });
  await idle();

  expect(push.register).not.toHaveBeenCalled();
  expect(push.unregister).not.toHaveBeenCalled();
  expect(browser.subscription()).not.toBeNull();
});

test('a slow or failing registration holds up nothing, and the next start tries again', async () => {
  fakeBrowser();
  switchOn();
  const slow = fakePush({ register: vi.fn(() => new Promise<void>(() => undefined)) });
  // The screen is there while the server hasn't answered.
  await open(slow);
  await waitFor(() => expect(slow.register).toHaveBeenCalled());
  cleanup();

  const failing = fakePush({
    register: vi.fn(() => Promise.reject(new ServiceError('offline', 'Offline'))),
  });
  await open(failing);
  await waitFor(() => expect(failing.register).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(isOn()).toBe(true);
  cleanup();

  const { push } = await open();
  await waitFor(() => expect(push.register).toHaveBeenCalled());
});

test('signing out unregisters first, while the session still answers', async () => {
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  const subscription = browser.subscription();
  const order: string[] = [];
  const push = fakePush({
    unregister: vi.fn(() => {
      order.push('unregister');
      return Promise.resolve();
    }),
  });
  const signOut = vi.fn(() => {
    order.push('signOut');
    return Promise.resolve();
  });
  await open(push, { signOut });

  await userEvent.click(signOutButton());
  await signedOut();

  expect(order).toEqual(['unregister', 'signOut']);
  expect(push.unregister).toHaveBeenCalledWith('https://push.example.com/device-1');
  expect(subscription?.unsubscribe).toHaveBeenCalled();
});

test('a server that never answers doesn’t block signing out, and the browser lets go', async () => {
  LIMITS.leaving = 30;
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  const subscription = browser.subscription();
  const push = fakePush({ unregister: vi.fn(() => new Promise<void>(() => undefined)) });
  const signOut = vi.fn(() => Promise.resolve());
  await open(push, { signOut });

  await userEvent.click(signOutButton());
  await signedOut();

  expect(signOut).toHaveBeenCalled();
  expect(subscription?.unsubscribe).toHaveBeenCalled();
});

test('a server that refuses doesn’t block signing out', async () => {
  fakeBrowser({ subscribed: true });
  switchOn();
  const push = fakePush({
    unregister: vi.fn(() => Promise.reject(new ServiceError('offline', 'Offline'))),
  });
  await open(push);

  await userEvent.click(signOutButton());
  await signedOut();
});

test('staying signed in after all registers the device again', async () => {
  const browser = fakeBrowser();
  switchOn();
  const signOut = vi.fn(() => Promise.reject(new SessionNotice('You are still signed in.')));
  const { push } = await open(fakePush(), { signOut });
  await waitFor(() => expect(push.register).toHaveBeenCalledTimes(1));

  await userEvent.click(signOutButton());

  await waitFor(() => expect(push.register).toHaveBeenCalledTimes(2));
  expect(push.unregister).toHaveBeenCalledWith('https://push.example.com/device-1');
  expect(browser.subscription()?.endpoint).toBe('https://push.example.com/device-2');
  expect(screen.getByText('You are still signed in.', IN_TOAST)).toBeDefined();
});

test('a registration still on its way when the person signs out takes itself back', async () => {
  const browser = fakeBrowser();
  switchOn();
  let answer!: () => void;
  const push = fakePush({
    register: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
  });
  await open(push);
  await waitFor(() => expect(push.register).toHaveBeenCalled());

  await userEvent.click(signOutButton());
  await signedOut();
  await act(async () => answer());

  await waitFor(() => expect(push.unregister).toHaveBeenCalledTimes(2));
  expect(browser.subscription()).toBeNull();
});

test('a session that ends by itself leaves the browser without a subscription', async () => {
  const browser = fakeBrowser({ subscribed: true });
  switchOn();
  const listeners: (() => void)[] = [];
  const { push } = await open(fakePush(), {
    onEnd: (listener) => {
      listeners.push(() => listener());
      return () => undefined;
    },
  });

  act(() => listeners.forEach((listener) => listener()));

  await waitFor(() => expect(browser.subscription()).toBeNull());
  expect(push.unregister).not.toHaveBeenCalled();
});

test('a message’s tap moves the open app to its address, and only to one of its own', async () => {
  const browser = fakeBrowser();
  await open(fakePush(), {}, '/settings/household');
  const send = (data: unknown) =>
    act(() => {
      browser.container.dispatchEvent(new MessageEvent('message', { data }));
    });

  send({ type: 'something-else', url: `${location.origin}/` });
  send({ type: 'bena:open', url: 'https://elsewhere.example.com/x' });
  send({ type: 'bena:open', url: 42 });
  expect(location.pathname).toBe('/settings/household');

  send({ type: 'bena:open', url: `${location.origin}/` });
  expect(location.pathname).toBe('/');
});
