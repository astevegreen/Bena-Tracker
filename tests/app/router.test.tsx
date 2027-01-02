import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Link } from '../../src/app/link.tsx';
import { goBack, navigate, tabIdOf, tabPath, useAddress } from '../../src/app/router.ts';

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  history.replaceState(null, '', '/start');
});
afterEach(() => vi.restoreAllMocks());

const Where = () => {
  const { pathname, search } = useAddress();
  return <output>{pathname + search}</output>;
};
const where = () => screen.getByRole('status').textContent;

test('every reader of the address follows it, also through Back', async () => {
  render(<Where />);
  act(() => {
    navigate('/a?x=1');
  });
  expect(where()).toBe('/a?x=1');
  act(() => {
    goBack('/fallback');
  });
  await waitFor(() => expect(where()).toBe('/start'));
});

test('Back from an address that was opened directly stays in the app', () => {
  render(<Where />);
  act(() => {
    goBack('/fallback');
  });
  expect(where()).toBe('/fallback');
  // A replaced address adds no step to go back.
  act(() => {
    navigate('/b', { replace: true });
    goBack('/fallback');
  });
  expect(where()).toBe('/fallback');
});

test('a tab’s address leads back to its id, whatever is in it', () => {
  for (const id of ['today', 'my tab', 'a/b', 'ü%'])
    expect(tabIdOf(new URL(tabPath(id), 'http://localhost').pathname)).toBe(id);
  expect(tabIdOf('/settings')).toBeNull();
  expect(tabIdOf('/tab/a/b')).toBeNull();
  expect(tabIdOf('/tab/%')).toBeNull();
});

test('a link goes there without loading the page, and leaves a modified click to the browser', () => {
  render(
    <>
      <Link to="/there">Go</Link>
      <Where />
    </>,
  );
  const link = screen.getByRole('link', { name: 'Go' });
  // jsdom can't open a tab; the test only needs to see who handled the click.
  const onClick = vi.fn((event: Event) => {
    event.preventDefault();
  });
  document.addEventListener('click', onClick);
  expect(fireEvent.click(link, { ctrlKey: true })).toBe(false);
  expect(where()).toBe('/start');
  fireEvent.click(link);
  expect(where()).toBe('/there');
  document.removeEventListener('click', onClick);
});
