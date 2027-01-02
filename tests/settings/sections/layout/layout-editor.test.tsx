import '../../../ui/helpers.ts';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { navigate } from '../../../../src/app/router.ts';
import {
  DEFAULT_LAYOUT,
  type LayoutConfig,
  type MemberPreferences,
} from '../../../../src/shared/domain/index.ts';
import { openApp, testSession, type TestSession } from '../../../app/session.tsx';
import { JAMIE } from '../../../data/fixture.ts';
import { IN_TOAST } from '../../../ui/in-toast.ts';

vi.mock('../../../../src/catalog/index.ts', async () =>
  (await import('../../../app/session.tsx')).catalogMock(),
);

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

const stored = (session: TestSession) =>
  new Promise<MemberPreferences>((resolve) => {
    const stop = session.repository.preferences.watch((value) => {
      resolve(value);
      queueMicrotask(() => stop());
    });
  });

const idsOn = async (session: TestSession, tab: string) =>
  (await stored(session)).layout?.tabs.find(({ id }) => id === tab)?.widgets.map(({ id }) => id);

async function openEditor(session = testSession()) {
  openApp('/settings/appearance', session);
  await screen.findByRole('region', { name: 'Today tab' });
  const tab = (name: string) => screen.getByRole('region', { name: `${name} tab` });
  const titlesOn = (name: string) =>
    [...tab(name).querySelectorAll('[data-widget-row] > p')].map((p) => p.textContent);
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
  return { session, tab, titlesOn, button };
}

const defer = () => {
  let refuse = () => {};
  const promise = new Promise<void>((_, reject) => {
    refuse = () => reject(new Error('refused'));
  });
  return { promise, refuse: () => refuse() };
};

test('it follows the theme and lists the default tabs and widgets', async () => {
  const { titlesOn } = await openEditor();
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(headings).toEqual(['Theme', 'Tabs and widgets']);
  expect(titlesOn('Today')).toEqual(['Summary', 'Resetting soon', 'Which card?']);
  expect(titlesOn('Perks')).toEqual(['Perks directory', 'Eligibility and spend']);
  expect(screen.queryByRole('region', { name: 'Not on any tab' })).toBeNull();
});

test('a widget moves up and down, and the focus goes with it', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();

  await user.click(button('Move Which card? up'));

  expect(titlesOn('Today')).toEqual(['Summary', 'Which card?', 'Resetting soon']);
  expect(await idsOn(session, 'today')).toEqual(['summary_strip', 'which_card', 'expiring_soon']);
  expect(document.activeElement).toBe(button('Move Which card? up'));
  expect(screen.getByText('Which card? moved up, now 2 of 3.')).toBeDefined();

  await user.click(button('Move Which card? up'));

  // At the top there is no "up" left: the other button has the focus.
  expect(button('Move Which card? up').disabled).toBe(true);
  expect(document.activeElement).toBe(button('Move Which card? down'));

  await user.click(button('Move Which card? down'));
  expect(titlesOn('Today')).toEqual(['Summary', 'Which card?', 'Resetting soon']);
});

test('a widget moves to another tab through the picker, and the focus follows it', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();

  await user.click(button('Move Summary to another tab'));
  const sheet = screen.getByRole('dialog', { name: 'Move Summary' });
  const choices = within(sheet)
    .getAllByRole('button')
    .map((choice) => choice.textContent);
  expect(choices).toEqual(['', 'Credits', 'Offers', 'Dining', 'Perks']);

  await user.click(within(sheet).getByRole('button', { name: 'Offers' }));

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(titlesOn('Today')).toEqual(['Resetting soon', 'Which card?']);
  expect(titlesOn('Offers')).toEqual(['Offers', 'Summary']);
  expect(await idsOn(session, 'offers')).toEqual(['targeted_offers', 'summary_strip']);
  expect(document.activeElement).toBe(button('Move Summary to another tab'));
});

test('a widget is hidden and shown, and the tab follows', async () => {
  const user = userEvent.setup();
  const { session } = await openEditor();
  const toggle = () => screen.getByRole('switch', { name: 'Show Which card?' });

  await user.click(toggle());

  expect(toggle().getAttribute('aria-checked')).toBe('false');
  expect((await stored(session)).layout?.tabs[0]?.widgets[2]).toEqual({
    id: 'which_card',
    hidden: true,
  });
  act(() => navigate('/tab/today'));
  await screen.findByRole('heading', { level: 1, name: 'Today' });
  expect(document.querySelector('[data-widget="which_card"]')).toBeNull();
  expect(document.querySelector('[data-widget="summary_strip"]')).not.toBeNull();

  act(() => navigate('/settings/appearance'));
  await user.click(await screen.findByRole('switch', { name: 'Show Which card?' }));
  expect((await stored(session)).layout?.tabs[0]?.widgets[2]).toEqual({ id: 'which_card' });
});

test('a tab is renamed, keeps its address, and the tab bar follows', async () => {
  const user = userEvent.setup();
  const { session } = await openEditor();
  const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name of tab 1' });
  expect(name.maxLength).toBe(200);
  expect(screen.queryByRole('button', { name: 'Save name' })).toBeNull();

  await user.clear(name);
  await user.type(name, 'Home{Enter}');

  expect(name.value).toBe('Home');
  expect(document.activeElement).toBe(name);
  expect(screen.getByRole('region', { name: 'Home tab' })).toBeDefined();
  expect((await stored(session)).layout?.tabs[0]).toMatchObject({ id: 'today', label: 'Home' });
  act(() => navigate('/tab/today'));
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(within(screen.getByRole('navigation', { name: 'Tabs' })).getByText('Home')).toBeDefined();
});

test('an empty tab name is refused where it is typed', async () => {
  const user = userEvent.setup();
  const { session, button } = await openEditor();
  const name = screen.getByRole('textbox', { name: 'Name of tab 2' });

  await user.clear(name);
  await user.click(button('Save name'));

  expect(screen.getByText('Enter a name for the tab.')).toBeDefined();
  expect(document.activeElement).toBe(name);
  expect((await stored(session)).layout).toBeUndefined();
});

test('a reset asks first, then removes the saved layout', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();
  await user.click(button('Move Which card? up'));

  await user.click(button('Reset to default'));
  await user.click(button('Keep mine'));
  expect(titlesOn('Today')).toEqual(['Summary', 'Which card?', 'Resetting soon']);

  await user.click(button('Reset to default'));
  await user.click(button('Reset'));

  expect(titlesOn('Today')).toEqual(['Summary', 'Resetting soon', 'Which card?']);
  expect((await stored(session)).layout).toBeUndefined();
  expect(document.activeElement).toBe(button('Reset to default'));
});

test('unknown ids survive, and a widget the layout doesn’t name can be added to a tab', async () => {
  const user = userEvent.setup();
  const session = testSession();
  const saved: LayoutConfig = {
    tabs: DEFAULT_LAYOUT.tabs.map((tab) => ({
      ...tab,
      widgets: [
        ...tab.widgets.filter(({ id }) => id !== 'which_card'),
        ...(tab.id === 'today' ? [{ id: 'not_built_yet' }] : []),
      ],
    })),
  };
  await session.repository.preferences.patch({ layout: saved });
  const { titlesOn, button } = await openEditor(session);
  expect(titlesOn('Today')).toEqual(['Summary', 'Resetting soon']);
  const spare = screen.getByRole('region', { name: 'Not on any tab' });
  expect(within(spare).getByText('Which card?')).toBeDefined();

  await user.click(button('Add Which card? to a tab'));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Today' }));

  expect(titlesOn('Today')).toEqual(['Summary', 'Resetting soon', 'Which card?']);
  expect(await idsOn(session, 'today')).toEqual([
    'summary_strip',
    'expiring_soon',
    'not_built_yet',
    'which_card',
  ]);
  expect(screen.queryByRole('region', { name: 'Not on any tab' })).toBeNull();
  expect(document.activeElement).toBe(button('Move Which card? to another tab'));
});

test('the other member’s preferences are left alone', async () => {
  const user = userEvent.setup();
  const { session, button } = await openEditor();
  const others = async () =>
    (await session.repository.exportBackup()).data.preferences.find(({ id }) => id === JAMIE);
  const before = await others();

  await user.click(button('Move Which card? up'));

  expect(before).toBeDefined();
  expect(await others()).toEqual(before);
});

test('a refused save goes back to the stored layout, says so, and keeps the focus', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();
  const save = defer();
  vi.spyOn(session.repository.preferences, 'patch').mockReturnValue(save.promise);

  await user.click(button('Move Which card? up'));
  expect(titlesOn('Today')).toEqual(['Summary', 'Which card?', 'Resetting soon']);

  await act(async () => save.refuse());

  expect(titlesOn('Today')).toEqual(['Summary', 'Resetting soon', 'Which card?']);
  expect(await screen.findByText(/Your layout couldn’t be saved/, IN_TOAST)).toBeDefined();
  expect(document.activeElement).toBe(button('Move Which card? up'));
});

test('quick taps add up, each save holding the ones before', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();
  // Nothing answers, as offline.
  const patch = vi
    .spyOn(session.repository.preferences, 'patch')
    .mockReturnValue(new Promise(() => {}));

  await user.click(button('Move Which card? up'));
  await user.click(button('Move Which card? up'));
  await user.click(screen.getByRole('switch', { name: 'Show Summary' }));

  expect(titlesOn('Today')).toEqual(['Which card?', 'Summary · Hidden', 'Resetting soon']);
  expect(patch).toHaveBeenCalledTimes(3);
  expect(patch.mock.lastCall?.[0].layout?.tabs[0]?.widgets).toEqual([
    { id: 'which_card' },
    { id: 'summary_strip', hidden: true },
    { id: 'expiring_soon' },
  ]);
});

test('once a save lands, a later change from another device is shown and built on', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();
  await user.click(button('Move Which card? up'));

  await act(() =>
    session.repository.preferences.patch({
      layout: {
        tabs: DEFAULT_LAYOUT.tabs.map((tab) =>
          tab.id === 'today' ? { ...tab, widgets: tab.widgets.toReversed() } : tab,
        ),
      },
    }),
  );

  expect(titlesOn('Today')).toEqual(['Which card?', 'Resetting soon', 'Summary']);
  await user.click(button('Move Summary up'));
  expect(await idsOn(session, 'today')).toEqual(['which_card', 'summary_strip', 'expiring_soon']);
});

test('a late refusal leaves the focus in the name being typed', async () => {
  const user = userEvent.setup();
  const { session, button } = await openEditor();
  const save = defer();
  vi.spyOn(session.repository.preferences, 'patch').mockReturnValue(save.promise);
  await user.click(button('Move Which card? up'));
  const name = screen.getByRole('textbox', { name: 'Name of tab 2' });
  await user.click(name);

  await act(async () => save.refuse());

  expect(document.activeElement).toBe(name);
});

test('a reset also drops a name that was typed and not saved', async () => {
  const user = userEvent.setup();
  const { button } = await openEditor();
  const name = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name of tab 1' });
  await user.clear(name());
  await user.type(name(), 'Half typed');

  await user.click(button('Reset to default'));
  await user.click(button('Reset'));

  expect(name().value).toBe('Today');
  expect(screen.queryByRole('button', { name: 'Save name' })).toBeNull();
});

test('two taps before the screen is drawn again both count', async () => {
  const { session, button } = await openEditor();

  act(() => {
    button('Move Which card? up').click();
    button('Move Summary down').click();
  });

  expect(await idsOn(session, 'today')).toEqual(['which_card', 'summary_strip', 'expiring_soon']);
});

test('a refusal of an older change does not undo the newer one', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();
  const first = defer();
  vi.spyOn(session.repository.preferences, 'patch')
    .mockReturnValueOnce(first.promise)
    .mockReturnValue(new Promise(() => {}));

  await user.click(button('Move Which card? up'));
  await user.click(button('Move Which card? up'));
  await act(async () => first.refuse());

  expect(titlesOn('Today')).toEqual(['Which card?', 'Summary', 'Resetting soon']);
  expect(screen.queryByText(/couldn’t be saved/)).toBeNull();
});

test('a change on its way is still shown after leaving and coming back', async () => {
  const user = userEvent.setup();
  const { session, button } = await openEditor();
  vi.spyOn(session.repository.preferences, 'patch').mockReturnValue(new Promise(() => {}));
  await user.click(button('Move Which card? up'));

  act(() => navigate('/settings'));
  act(() => navigate('/settings/appearance'));

  const today = await screen.findByRole('region', { name: 'Today tab' });
  expect(today.querySelectorAll('[data-widget-row] > p')[1]?.textContent).toBe('Which card?');
});

test('every control works from the keyboard', async () => {
  const user = userEvent.setup();
  const { session, titlesOn, button } = await openEditor();

  act(() => button('Move Summary down').focus());
  await user.keyboard('{Enter}');
  expect(titlesOn('Today')).toEqual(['Resetting soon', 'Summary', 'Which card?']);
  await user.tab();
  expect(document.activeElement).toBe(button('Move Summary to another tab'));
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Show Summary' }));
  await user.keyboard(' ');
  expect(titlesOn('Today')[1]).toBe('Summary · Hidden');

  await user.tab({ shift: true });
  await user.keyboard('{Enter}');
  act(() => within(screen.getByRole('dialog')).getByRole('button', { name: 'Dining' }).focus());
  await user.keyboard('{Enter}');
  expect(await idsOn(session, 'dining')).toEqual(['dining_directory', 'summary_strip']);
});

test('it has no accessibility problems, with or without a sheet open', async () => {
  const user = userEvent.setup();
  const { button } = await openEditor();
  const check = async () =>
    (await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })).violations;

  expect(await check()).toEqual([]);
  await user.click(button('Move Summary to another tab'));
  expect(await check()).toEqual([]);
});
