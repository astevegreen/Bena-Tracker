import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LINGER_MS, useLive } from '../../src/data/live.ts';
import type { Watchable } from '../../src/data/watchable.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function source() {
  const open = new Set<{ value: (v: string) => void; error: ((e: Error) => void) | undefined }>();
  const watchable: Watchable<string> = {
    watch(value, error) {
      const entry = { value, error };
      open.add(entry);
      started();
      return () => open.delete(entry);
    },
  };
  const started = vi.fn();
  return {
    watchable,
    started,
    open,
    send: (v: string) => act(() => open.forEach((entry) => entry.value(v))),
    fail: () => act(() => open.forEach((entry) => entry.error?.(new Error('gone')))),
  };
}

function Reader({ of }: { of: Watchable<string> }) {
  const live = useLive(of);
  return <p>{live.status === 'ready' ? live.value : live.status}</p>;
}
const shown = () => screen.getAllByText(/./).map((p) => p.textContent);

test('readers of the same thing share one subscription, and all follow it', () => {
  const { watchable, started, send } = source();
  render(
    <>
      <Reader of={watchable} />
      <Reader of={watchable} />
    </>,
  );
  expect(started).toHaveBeenCalledOnce();
  send('one');
  expect(screen.getAllByText('one')).toHaveLength(2);
  send('two');
  expect(screen.getAllByText('two')).toHaveLength(2);
});

test('the subscription outlives a change of tab, then closes', () => {
  const { watchable, started, open, send } = source();
  const first = render(<Reader of={watchable} />);
  send('one');
  first.unmount();
  vi.advanceTimersByTime(LINGER_MS - 1);
  const second = render(<Reader of={watchable} />);
  // At once, without loading again.
  expect(shown()).toContain('one');
  expect(started).toHaveBeenCalledOnce();
  second.unmount();
  vi.advanceTimersByTime(LINGER_MS);
  expect(open.size).toBe(0);
  render(<Reader of={watchable} />);
  expect(started).toHaveBeenCalledTimes(2);
});

test('an error is shown, and the next reader starts again', () => {
  const { watchable, started, send, fail } = source();
  const first = render(<Reader of={watchable} />);
  fail();
  expect(screen.getByText('error')).toBeDefined();
  first.unmount();
  render(<Reader of={watchable} />);
  expect(started).toHaveBeenCalledTimes(2);
  send('back');
  expect(screen.getByText('back')).toBeDefined();
});
