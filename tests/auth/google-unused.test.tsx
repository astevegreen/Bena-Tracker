// What nobody asked for isn't loaded: the demo and the sign-in screen work without one line of Firebase.
import '../ui/helpers.ts';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import { writeMarker } from '../../src/auth/methods/google/marker.ts';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('firebase/app', () => {
  loaded.push('app');
  return {};
});
vi.mock('firebase/auth', () => {
  loaded.push('auth');
  return {};
});
vi.mock('firebase/firestore', () => {
  loaded.push('firestore');
  return {};
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

test('the sign-in screen has both buttons, Google first', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  history.replaceState(null, '', '/');
  render(<App />);
  await screen.findByRole('button', { name: 'Sign in with Google' });
  const names = screen.getAllByRole('button').map((button) => button.textContent);
  expect(names).toEqual(['Sign in with Google', 'Try the demo']);
  expect(fetch).not.toHaveBeenCalled();
  expect(loaded).toEqual([]);
});

test('the demo link wins over someone who is signed in', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  writeMarker({ state: 'open', config: { apiKey: 'k', projectId: 'p' }, uid: 'uid-robin' });
  history.replaceState(null, '', '/?demo=1');
  render(<App />);
  expect(await screen.findByText('You are in the demo. All of it is made up.')).toBeDefined();
  expect(fetch).not.toHaveBeenCalled();
  expect(loaded).toEqual([]);
});
