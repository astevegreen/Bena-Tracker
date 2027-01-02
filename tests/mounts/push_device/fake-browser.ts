// As much of a browser with push messages as the app uses, and a server that takes the registrations.
import { vi } from 'vitest';
import { createDemoService } from '../../../src/data/demo/service.ts';
import type { HouseholdService, PushService } from '../../../src/data/service.ts';
import type { PushSubscriptionData } from '../../../src/shared/api/index.ts';
import { fixtureHousehold, ROBIN } from '../../data/fixture.ts';

/** The server's public key, and the bytes it stands for. */
export const SERVER_KEY = 'AQIDBA';
const KEY_BYTES = [1, 2, 3, 4];

/** Where this device's switch is kept, for the fixture household's signed-in member. */
export const SWITCH_KEY = `bena:push:${fixtureHousehold().settings.id}/${ROBIN}`;
export const switchOn = () => localStorage.setItem(SWITCH_KEY, 'on');
export const isOn = () => localStorage.getItem(SWITCH_KEY) === 'on';

export interface FakeBrowserOptions {
  permission?: NotificationPermission;
  /** What the person answers when asked. */
  answer?: NotificationPermission;
  /** The browser already holds a subscription. */
  subscribed?: boolean;
  /** No service worker gets ready, as in development. */
  neverReady?: boolean;
  serverKeyBytes?: number[];
}

export function fakeBrowser(options: FakeBrowserOptions = {}) {
  const {
    permission = 'granted',
    answer = 'granted',
    subscribed = false,
    neverReady = false,
    serverKeyBytes = KEY_BYTES,
  } = options;
  let made = 0;
  let current: FakeSubscription | null = null;

  const make = (keyBytes: number[]) => {
    const endpoint = `https://push.example.com/device-${++made}`;
    const subscription = {
      endpoint,
      options: { applicationServerKey: Uint8Array.from(keyBytes).buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
      unsubscribe: vi.fn(() => {
        if (current === subscription) current = null;
        return Promise.resolve(true);
      }),
    };
    return subscription;
  };
  type FakeSubscription = ReturnType<typeof make>;
  if (subscribed) current = make(serverKeyBytes);

  const pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(current)),
    subscribe: vi.fn((asked: { applicationServerKey: Uint8Array }) => {
      current = make([...asked.applicationServerKey]);
      return Promise.resolve(current);
    }),
  };
  const registration = { pushManager };
  const container = Object.assign(new EventTarget(), {
    ready: neverReady ? new Promise<never>(() => undefined) : Promise.resolve(registration),
    getRegistration: vi.fn(() => Promise.resolve(registration)),
    startMessages: vi.fn(),
  });

  const FakeNotification = {
    permission: permission as NotificationPermission,
    requestPermission: vi.fn(() => {
      FakeNotification.permission = answer;
      return Promise.resolve(answer);
    }),
  };

  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('PushManager', {});
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });

  return {
    pushManager,
    container,
    Notification: FakeNotification,
    subscription: () => current,
  };
}

export function removeFakeBrowser() {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  Reflect.deleteProperty(navigator, 'standalone');
}

export function fakePush(over: Partial<PushService> = {}) {
  return {
    publicKey: vi.fn(() => Promise.resolve(SERVER_KEY)),
    register: vi.fn((_: PushSubscriptionData) => Promise.resolve()),
    unregister: vi.fn((_: string) => Promise.resolve()),
    ...over,
  };
}

export const serviceWith = (push: PushService): HouseholdService => ({
  ...createDemoService(),
  push,
});
