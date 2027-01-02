// The real ways in, and the order in which the app asks them at the start.
import '../ui/helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import { resumeSession } from '../../src/auth/registry.ts';
import { testMethod, testSession } from '../app/session.tsx';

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
});
