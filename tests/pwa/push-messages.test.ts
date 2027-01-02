import { expect, test, vi } from 'vitest';
import {
  appAddress,
  listenForPush,
  notificationFor,
  type PushWorker,
} from '../../src/pwa/sw/push-messages.ts';

const ORIGIN = 'https://app.example.com';
const HOME = `${ORIGIN}/`;

const payload = (value: unknown) => ({ json: () => value });

test('shows the message with its tag, and remembers where a tap leads', () => {
  const message = { title: 'This week', body: 'AMEX 1: a credit resets', url: '/', tag: 'weekly' };

  expect(notificationFor(payload(message), ORIGIN)).toEqual({
    title: 'This week',
    options: {
      body: 'AMEX 1: a credit resets',
      icon: '/icons/icon-192.png',
      tag: 'weekly',
      data: { url: HOME },
    },
  });
});

test.each([
  ['nothing', null],
  ['text that isn’t JSON', { json: () => JSON.parse('{') as unknown }],
  ['a number', payload(3)],
  ['null', payload(null)],
  ['a list', payload(['a'])],
  ['fields of other kinds', payload({ title: 7, body: {}, url: [], tag: false })],
  ['empty fields', payload({ title: '  ', body: '', tag: '' })],
])('a payload that is %s still shows something, and leads home', (_, data) => {
  const { title, options } = notificationFor(data, ORIGIN);

  expect(title).toBe('Bena-Tracker');
  expect(options.body).toBeTruthy();
  expect(options.data).toEqual({ url: HOME });
  expect(options).not.toHaveProperty('tag');
});

test.each([
  ['/', HOME],
  ['/tab/credits?from=push#top', `${ORIGIN}/tab/credits?from=push#top`],
  [`${ORIGIN}/settings`, `${ORIGIN}/settings`],
  ['https://elsewhere.example.com/', HOME],
  ['//elsewhere.example.com/', HOME],
  ['\\\\elsewhere.example.com\\', HOME],
  ['http://app.example.com/', HOME],
  ['javascript:alert(1)', HOME],
  ['data:text/html,x', HOME],
  [`blob:${ORIGIN}/id`, HOME],
  ['/api/calendar/token.ics', HOME],
  ['/__/auth/handler', HOME],
  [`${ORIGIN}//elsewhere.example.com`, `${ORIGIN}/elsewhere.example.com`],
  ['https://', HOME],
])('the address %s opens %s', (asked, opened) => {
  expect(appAddress(asked, ORIGIN)).toBe(opened);
});

interface FakeWindow {
  url: string;
  focus: ReturnType<typeof vi.fn>;
  postMessage: ReturnType<typeof vi.fn>;
}

const windowAt = (url: string): FakeWindow => ({
  url,
  focus: vi.fn(() => Promise.resolve()),
  postMessage: vi.fn(),
});

/** A starting worker, with the events it listens to. */
function start(windows: FakeWindow[] = []) {
  const listeners: Record<string, (event: never) => void> = {};
  const worker = {
    location: { origin: ORIGIN },
    registration: { showNotification: vi.fn(() => Promise.resolve()) },
    clients: {
      matchAll: vi.fn(() => Promise.resolve(windows)),
      openWindow: vi.fn(() => Promise.resolve()),
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      listeners[type] = listener;
    },
  };
  listenForPush(worker as unknown as PushWorker);

  const emit = async (type: string, event: object) => {
    const waiting: Promise<unknown>[] = [];
    listeners[type]?.({
      ...event,
      waitUntil: (done: Promise<unknown>) => waiting.push(done),
    } as never);
    await Promise.all(waiting);
  };
  const tap = async (data: unknown) => {
    const close = vi.fn();
    await emit('notificationclick', { notification: { data, close } });
    expect(close).toHaveBeenCalled();
  };
  return { worker, emit, tap };
}

test('a push shows a notification, even a broken one', async () => {
  const { worker, emit } = start();
  await emit('push', { data: payload({ title: 'This week', body: 'x', tag: 'weekly' }) });
  await emit('push', { data: null });

  expect(worker.registration.showNotification).toHaveBeenNthCalledWith(
    1,
    'This week',
    expect.objectContaining({ tag: 'weekly' }),
  );
  expect(worker.registration.showNotification).toHaveBeenCalledTimes(2);
});

test('a tap brings the open app forward and says where to go', async () => {
  const other = windowAt(`${ORIGIN}/__/auth/handler`);
  const app = windowAt(`${ORIGIN}/settings`);
  const { worker, tap } = start([other, app]);

  await tap({ url: HOME });

  expect(app.focus).toHaveBeenCalled();
  expect(app.postMessage).toHaveBeenCalledWith({ type: 'bena:open', url: HOME });
  expect(other.focus).not.toHaveBeenCalled();
  expect(worker.clients.openWindow).not.toHaveBeenCalled();
});

test('a window already at the address comes first', async () => {
  const elsewhere = windowAt(`${ORIGIN}/settings`);
  const there = windowAt(HOME);
  const { tap } = start([elsewhere, there]);

  await tap({ url: HOME });

  expect(there.focus).toHaveBeenCalled();
  expect(elsewhere.focus).not.toHaveBeenCalled();
});

test('a tap opens the app when no window is there, or it can’t be brought forward', async () => {
  const closed = start();
  await closed.tap({ url: HOME });
  expect(closed.worker.clients.openWindow).toHaveBeenCalledWith(HOME);

  const app = windowAt(HOME);
  app.focus.mockRejectedValue(new Error('not allowed'));
  const stuck = start([app]);
  await stuck.tap({ url: HOME });
  expect(stuck.worker.clients.openWindow).toHaveBeenCalledWith(HOME);
});

test('a tap never leaves the app, whatever the notification holds', async () => {
  const { worker, tap } = start();
  await tap({ url: 'https://elsewhere.example.com/' });
  await tap(undefined);

  expect(worker.clients.openWindow.mock.calls).toEqual([[HOME], [HOME]]);
});
