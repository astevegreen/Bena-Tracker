import './helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Sheet } from '../../src/ui/sheet.tsx';
import { ToastProvider, useToast, type ToastApi } from '../../src/ui/toast.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

let api: ToastApi;
const seen = new Set<ToastApi>();

function Probe() {
  api = useToast();
  seen.add(api);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Sheet open={open} title="Edit" onClose={() => setOpen(false)}>
        Content
      </Sheet>
    </>
  );
}

const setup = () => {
  seen.clear();
  return render(
    <ToastProvider>
      <Probe />
    </ToastProvider>,
  );
};
function show(options: Parameters<ToastApi['show']>[0]): number {
  let id = 0;
  act(() => {
    id = api.show(options);
  });
  return id;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const messages = () => screen.queryAllByRole('listitem').map((item) => item.textContent);
const button = (name: string) => screen.getByRole('button', { name });

describe('toasts', () => {
  test('go after six seconds, or the time given, or never', async () => {
    setup();
    show({ message: 'Saved' });
    show({ message: 'Quick', durationMs: 1000 });
    show({ message: 'Stays', durationMs: Infinity });
    await wait(1000);
    expect(messages()).toEqual(['Saved', 'Stays']);
    await wait(4999);
    expect(messages()).toEqual(['Saved', 'Stays']);
    await wait(1);
    expect(messages()).toEqual(['Stays']);
    await wait(60_000);
    expect(messages()).toEqual(['Stays']);
  });

  test('sit in the top layer where the browser has popovers', () => {
    const showPopover = vi.fn();
    Object.assign(HTMLElement.prototype, { showPopover });
    try {
      setup();
      show({ message: 'Saved' });
      // By attribute: jsdom keeps an unshown popover hidden, and a hidden element has no name.
      const region = document.querySelector('[role="region"]');
      expect(region?.getAttribute('popover')).toBe('manual');
      expect(showPopover).toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
    }
  });

  test('keeps one api, and dismisses by id', () => {
    setup();
    const id = show({ message: 'Saved' });
    act(() => api.dismiss(id));
    expect(messages()).toEqual([]);
    expect(seen.size).toBe(1);
  });

  test('holds three at most, the newest at the bottom', () => {
    setup();
    for (const message of ['One', 'Two', 'Three', 'Four']) show({ message });
    expect(messages()).toEqual(['Two', 'Three', 'Four']);
  });

  test('keeps a staying toast when later ones need room', () => {
    setup();
    show({ message: 'Stays', durationMs: Infinity });
    for (const message of ['One', 'Two', 'Three']) show({ message });
    expect(messages()).toEqual(['Stays', 'Two', 'Three']);
  });

  test.each([
    ['hover', 'pointerEnter', 'pointerLeave'],
    ['focus', 'focusIn', 'focusOut'],
  ] as const)('pauses on %s and resumes with the time left', async (_, start, end) => {
    setup();
    show({ message: 'Saved' });
    await wait(4000);
    const target = button('Dismiss');
    fireEvent[start](target);
    await wait(60_000);
    expect(messages()).toEqual(['Saved']);
    fireEvent[end](target);
    await wait(1999);
    expect(messages()).toEqual(['Saved']);
    await wait(1);
    expect(messages()).toEqual([]);
  });

  test('pauses while the page is hidden', async () => {
    setup();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const turn = (value: boolean) => {
      hidden.mockReturnValue(value);
      fireEvent(document, new Event('visibilitychange'));
    };
    show({ message: 'Saved' });
    await wait(5000);
    turn(true);
    await wait(60_000);
    expect(messages()).toEqual(['Saved']);
    turn(false);
    await wait(1000);
    expect(messages()).toEqual([]);
  });

  test('runs an action once and goes', () => {
    setup();
    const onAction = vi.fn();
    show({ message: 'Removed', action: { label: 'Undo', onAction } });
    const undo = button('Undo');
    act(() => {
      undo.click();
      undo.click();
    });
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(messages()).toEqual([]);
  });

  test.each([
    ['rejects', () => Promise.reject(new Error('no'))],
    [
      'throws',
      () => {
        throw new Error('no');
      },
    ],
  ])('says so when the action %s', async (_, onAction) => {
    setup();
    show({ message: 'Removed', action: { label: 'Undo', onAction } });
    fireEvent.click(button('Undo'));
    await wait(0);
    expect(messages()).toEqual(['Undo didn’t work.']);
  });

  test('is read out once, politely, without the names of its buttons', async () => {
    const { container } = setup();
    show({ message: 'Removed', action: { label: 'Undo', onAction: () => {} } });
    await wait(100);
    const live = container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toBe('Removed. Actions available');
    await wait(3000);
    expect(live?.childElementCount).toBe(1);
  });

  test('leaves no timer behind when the page goes', () => {
    const { unmount } = setup();
    show({ message: 'Saved' });
    show({ message: 'Quick', durationMs: 50 });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    // As when a write fails after that.
    api.show({ message: 'Late' });
    expect(vi.getTimerCount()).toBe(0);
  });

  test('hands focus to the next toast, then back where it was', async () => {
    setup();
    show({ message: 'One' });
    show({ message: 'Two' });
    const opener = button('Open');
    act(() => opener.focus());
    const [first] = screen.getAllByRole('button', { name: 'Dismiss' });
    act(() => first?.focus());
    fireEvent.click(first as HTMLElement);
    expect(document.activeElement).toBe(button('Dismiss'));
    fireEvent.click(button('Dismiss'));
    expect(document.activeElement).toBe(opener);
    // Nothing is left paused.
    show({ message: 'Three' });
    await wait(6000);
    expect(messages()).toEqual([]);
  });

  test('moves inside an open sheet, where they can be used, and back out', async () => {
    setup();
    show({ message: 'Saved' });
    await wait(2000);
    fireEvent.click(button('Open'));
    const dialog = screen.getByRole('dialog');
    const region = () => screen.getByRole('region', { name: 'Notifications' });
    expect(dialog.contains(region())).toBe(true);

    show({ message: 'In the sheet' });
    await wait(100);
    expect(dialog.querySelector('[aria-live]')?.textContent).toBe('In the sheet');

    fireEvent.click(button('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(messages()).toEqual(['Saved', 'In the sheet']);
    await wait(3900);
    expect(messages()).toEqual(['In the sheet']);
  });
});
