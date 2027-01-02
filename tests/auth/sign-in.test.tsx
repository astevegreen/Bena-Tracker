// The real ways in, and the order in which the app asks them at the start.
import '../ui/helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import { resumeSession, signInMethods } from '../../src/auth/registry.ts';
import { SessionNotice } from '../../src/auth/types.ts';
import { openApp, testMethod, testSession } from '../app/session.tsx';
import { IN_TOAST } from '../ui/in-toast.ts';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const DEMO = 'You are in the demo. All of it is made up.';
const openAt = (address: string) => {
  history.replaceState(null, '', address);
  return render(<App />);
};
const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const signInScreen = () => screen.findByRole('button', { name: 'Try the demo' });

// The first start also loads the demo's and the sign-in screen's code, which can take seconds on a busy computer. What
// the tests wait for is only what comes after.
beforeAll(async () => {
  for (const method of signInMethods) await method.resume(new URL('/', location.href));
  const first = openAt('/?demo=1');
  await screen.findByText(DEMO, undefined, { timeout: 20_000 });
  first.unmount();
}, 30_000);

describe('the demo', () => {
  test('opens from its link, with no request to anywhere', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    openAt('/?demo=1');
    expect(await screen.findByText(DEMO)).toBeDefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  test('opens from its button, stays through a reload, and ends when left', async () => {
    const first = openAt('/');
    await signInScreen();
    await tap('Try the demo');
    expect(await screen.findByText(DEMO)).toBeDefined();
    first.unmount();
    const second = openAt('/');
    expect(await screen.findByText(DEMO)).toBeDefined();
    await tap('Sign in');
    await signInScreen();
    second.unmount();
    openAt('/');
    await signInScreen();
    expect(screen.queryByText(DEMO)).toBeNull();
  });

  test('does not open by itself in a new tab', async () => {
    const first = openAt('/?demo=1');
    await screen.findByText(DEMO);
    first.unmount();
    // What a tab keeps to itself.
    sessionStorage.clear();
    openAt('/');
    await signInScreen();
  });

  test('opens without storage too', async () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    openAt('/?demo=1');
    expect(await screen.findByText(DEMO)).toBeDefined();
  });
});

describe('at the start', () => {
  const url = new URL('https://app.example.com/');

  test('the methods are asked by resumeOrder, until one has a session', async () => {
    const asked: string[] = [];
    const session = testSession();
    const method = (id: string, resumeOrder: number, found: typeof session | null) =>
      testMethod(session, {
        id,
        resumeOrder,
        resume: () => {
          asked.push(id);
          return Promise.resolve(found);
        },
      });
    const methods = [method('c', 30, session), method('b', 20, session), method('a', 10, null)];
    expect(await resumeSession(url, methods)).toBe(session);
    expect(asked).toEqual(['a', 'b']);
    expect(await resumeSession(url, methods.slice(2))).toBeNull();
  });

  test('one that fails is passed over', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const session = testSession();
    const broken = testMethod(session, {
      resumeOrder: 1,
      resume: () => Promise.reject(new Error('broken')),
    });
    expect(await resumeSession(url, [broken, testMethod(session)])).toBe(session);
    expect(error).toHaveBeenCalledOnce();
  });

  test('a reason for the person gives way to a session, and the first one counts', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const refuses = (resumeOrder: number, reason: SessionNotice) =>
      testMethod(testSession(), { resumeOrder, resume: () => Promise.reject(reason) });
    const first = new SessionNotice('First.');
    const session = testSession();
    expect(await resumeSession(url, [refuses(1, first), testMethod(session)])).toBe(session);
    const methods = [refuses(20, new SessionNotice('Later.')), refuses(1, first)];
    await expect(resumeSession(url, methods)).rejects.toBe(first);
    // It is no failure, so the log has nothing of it.
    expect(error).not.toHaveBeenCalled();
  });
});

describe('a reason that the person should know', () => {
  const words = () => screen.getByRole('alert').textContent;
  const notice = new SessionNotice('You are not invited.');
  const button = () => screen.findByRole('button', { name: 'Sign in for the test' });

  test('from the start is on the sign-in screen until the next tap', async () => {
    let answer: (session: null) => void = () => undefined;
    const method = testMethod(testSession(), {
      resume: () => Promise.reject(notice),
      signIn: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    render(<App methods={[method]} />);
    await button();
    expect(words()).toBe('You are not invited.');
    await tap('Sign in for the test');
    expect(words()).toBe('');
    await act(async () => answer(null));
    expect(words()).toBe('');
  });

  test('after a tap is shown as it is, and anything else in general words', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let reason: Error = notice;
    const signIn = () => Promise.reject(reason);
    render(<App methods={[testMethod(testSession(), { resumes: false, signIn })]} />);
    await button();
    await tap('Sign in for the test');
    expect(words()).toBe('You are not invited.');
    expect(error).not.toHaveBeenCalled();
    reason = new Error('broken');
    await tap('Sign in for the test');
    expect(words()).toContain('Check your connection');
    expect(error).toHaveBeenCalledOnce();
  });

  test('gives way to the demo link', async () => {
    history.replaceState(null, '', '/?demo=1');
    const resume = () => Promise.reject(notice);
    const demo = signInMethods.filter(({ id }) => id === 'demo');
    render(<App methods={[testMethod(testSession(), { resumeOrder: 1, resume }), ...demo]} />);
    expect(await screen.findByText(DEMO)).toBeDefined();
    expect(screen.queryByText('You are not invited.')).toBeNull();
  });

  test('is shown when signing out has to wait, and when the session ends by itself', async () => {
    let end: (reason?: SessionNotice) => void = () => undefined;
    const session = testSession(undefined, {
      signOut: () => Promise.reject(new SessionNotice('You are still here.')),
      onEnd: (listener) => {
        end = listener;
        return () => undefined;
      },
    });
    openApp('/settings/household', session);
    await screen.findByRole('button', { name: 'Sign out' });
    await tap('Sign out');
    expect(await screen.findByText('You are still here.', IN_TOAST)).toBeDefined();
    act(() => end(notice));
    await button();
    expect(words()).toBe('You are not invited.');
  });
});
