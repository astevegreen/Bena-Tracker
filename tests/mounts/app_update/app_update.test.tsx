import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import mount from '../../../src/mounts/app_update/index.tsx';
import { CHECK_EVERY_MS } from '../../../src/mounts/app_update/watch.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import { FakeRegistration, FakeWorker, fakeContainer } from './fake-service-worker.ts';

const reload = vi.fn();
const AppUpdate = mount.Component;

const open = (tabs = 1) =>
  render(
    <>
      {Array.from({ length: tabs }, (_, tab) => (
        <ToastProvider key={tab}>
          <AppUpdate tabId={null} />
        </ToastProvider>
      ))}
    </>,
  );

/** Lets the registration resolve. */
const settle = () => act(async () => undefined);

/** A page that an older version controls. */
function running() {
  const registration = new FakeRegistration();
  registration.active = new FakeWorker('activated');
  return registration;
}

const notice = () => screen.queryByText('Update available');
const reloadButton = () => screen.getByRole('button', { name: 'Reload' });

beforeEach(() => {
  vi.stubEnv('PROD', true);
  vi.stubGlobal('location', { reload });
});

afterEach(() => {
  cleanup();
  reload.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

test('a first install says nothing and reloads nothing', async () => {
  const registration = new FakeRegistration();
  const container = fakeContainer(registration);
  open();
  await settle();
  expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });

  act(() => {
    registration.install().activate();
  });

  expect(notice()).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test('a version already waiting is offered, without taking focus, and stays', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const registration = running();
  registration.waiting = new FakeWorker('installed');
  fakeContainer(registration);
  open();
  await settle();

  expect(notice()).not.toBeNull();
  expect(document.activeElement).toBe(document.body);
  act(() => {
    vi.advanceTimersByTime(10 * 60_000);
  });
  expect(notice()).not.toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test('a version found later is offered once it is ready, and the tap switches to it', async () => {
  const registration = running();
  fakeContainer(registration);
  open();
  await settle();

  let next!: FakeWorker;
  act(() => {
    next = registration.find();
  });
  expect(notice()).toBeNull();
  act(() => next.become('installed'));

  await userEvent.click(reloadButton());
  expect(next.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  expect(reload).not.toHaveBeenCalled();

  act(() => next.activate());
  expect(reload).toHaveBeenCalledTimes(1);
  act(() => next.become('redundant'));
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a tap after another tab has switched only reloads, though a still newer version waits', async () => {
  const registration = running();
  fakeContainer(registration);
  open();
  await settle();
  let next!: FakeWorker;
  act(() => {
    next = registration.install();
    next.activate();
  });
  let newest!: FakeWorker;
  act(() => {
    newest = registration.install();
  });

  await userEvent.click(reloadButton());

  expect(newest.postMessage).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a tap still reloads when a newer version replaces the one it asked to take over', async () => {
  const registration = running();
  fakeContainer(registration);
  open();
  await settle();
  let next!: FakeWorker;
  act(() => {
    next = registration.install();
  });

  await userEvent.click(reloadButton());
  act(() => next.become('redundant'));

  expect(reload).toHaveBeenCalledTimes(1);
});

test('after a dismissal there is no second notice in the same visit', async () => {
  const registration = running();
  fakeContainer(registration);
  open();
  await settle();
  act(() => {
    registration.install();
  });

  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  act(() => {
    registration.install();
  });

  expect(notice()).toBeNull();
  expect(reload).not.toHaveBeenCalled();
});

test('one tab accepting reloads no other tab, which can reload later', async () => {
  const registration = running();
  fakeContainer(registration);
  open(2);
  await settle();
  let next!: FakeWorker;
  act(() => {
    next = registration.install();
  });
  const [first, second] = screen.getAllByRole('button', { name: 'Reload' });
  if (!first || !second) throw new Error('Both tabs should offer the reload');

  await userEvent.click(first);
  act(() => next.activate());
  expect(reload).toHaveBeenCalledTimes(1);
  expect(notice()).not.toBeNull();

  // Nothing waits any more: the tap only has to reload.
  registration.waiting = null;
  await userEvent.click(second);
  expect(reload).toHaveBeenCalledTimes(2);
});

test('looks for a new version on return and now and then, but not offline or in quick succession', async () => {
  vi.useFakeTimers();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const registration = running();
  fakeContainer(registration);
  open();
  await settle();
  const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));

  comeBack();
  expect(registration.update).not.toHaveBeenCalled();
  vi.advanceTimersByTime(CHECK_EVERY_MS);
  expect(registration.update).toHaveBeenCalledTimes(1);
  comeBack();
  expect(registration.update).toHaveBeenCalledTimes(1);

  online.mockReturnValue(false);
  vi.advanceTimersByTime(3 * CHECK_EVERY_MS);
  expect(registration.update).toHaveBeenCalledTimes(1);

  online.mockReturnValue(true);
  registration.update.mockRejectedValueOnce(new Error('no network'));
  comeBack();
  expect(registration.update).toHaveBeenCalledTimes(2);

  cleanup();
  vi.advanceTimersByTime(3 * CHECK_EVERY_MS);
  expect(registration.update).toHaveBeenCalledTimes(2);
});

test('registers only after the page has loaded', async () => {
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  const container = fakeContainer(running());
  open();
  await settle();
  expect(container.register).not.toHaveBeenCalled();

  act(() => void window.dispatchEvent(new Event('load')));
  expect(container.register).toHaveBeenCalledTimes(1);
});

test('does nothing outside a build', async () => {
  vi.stubEnv('PROD', false);
  const container = fakeContainer(running());
  open();
  await settle();
  expect(container.register).not.toHaveBeenCalled();
});

test('a failed registration is silent', async () => {
  const container = fakeContainer(running());
  container.register.mockRejectedValue(new Error('refused'));
  open();
  await settle();
  expect(notice()).toBeNull();
});

test('a browser without service workers is left alone', async () => {
  expect('serviceWorker' in navigator).toBe(false);
  open();
  await settle();
  expect(notice()).toBeNull();
});
