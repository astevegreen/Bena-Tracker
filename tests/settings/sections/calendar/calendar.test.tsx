import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, expect, test, vi } from 'vitest';
import type { Session } from '../../../../src/auth/types.ts';
import { createDemoService } from '../../../../src/data/demo/service.ts';
import type { CalendarService } from '../../../../src/data/service.ts';
import section from '../../../../src/settings/sections/calendar/index.tsx';
import { ServiceError, type CalendarSubscription } from '../../../../src/shared/api/index.ts';
import { googleEventLink } from '../../../../src/settings/sections/calendar/links.ts';
import { freezeToday, testSession } from '../../../app/session.tsx';
import { fixtureHousehold, ROBIN } from '../../../data/fixture.ts';
import { show } from '../../household/show.tsx';
import { IN_TOAST } from '../../../ui/in-toast.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'share');
});

const ADDRESS = 'https://app.example.com/api/calendar/made-up-token.ics';

/** A server that keeps whether there is an address. */
function fakeCalendar(start: CalendarSubscription = { active: false }) {
  let now = start;
  return {
    status: vi.fn(() => Promise.resolve(now)),
    create: vi.fn(() => {
      now = { active: true, createdOn: '2030-03-15' };
      return Promise.resolve({ url: ADDRESS });
    }),
    revoke: vi.fn(() => {
      now = { active: false };
      return Promise.resolve();
    }),
  } satisfies CalendarService;
}

const active = () => fakeCalendar({ active: true, createdOn: '2030-03-02' });

async function open(calendar: CalendarService = fakeCalendar(), over: Partial<Session> = {}) {
  const session = testSession(fixtureHousehold(), {
    service: { ...createDemoService(), calendar },
    ...over,
  });
  await show(section, fixtureHousehold(), session);
  return { calendar, session };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => userEvent.click(button(name));
const field = () => screen.queryByRole('textbox', { name: 'Calendar address' });
const choice = (name: string) => screen.getByRole('switch', { name });
const own = async ({ repository }: ReturnType<typeof testSession>) =>
  (await repository.exportBackup()).data.preferences.find(({ id }) => id === ROBIN)?.calendar;

test('makes an address, shows it once with a way to copy it, and says so', async () => {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const { calendar } = await open();

  await user.click(button('Create calendar address'));

  expect(field()).toHaveProperty('value', ADDRESS);
  expect(field()?.hasAttribute('readonly')).toBe(true);
  expect(document.activeElement).toBe(field());
  expect(screen.getByText(/can’t be shown again/)).toBeDefined();
  expect(screen.getByText(/Dates appear after the next daily run/)).toBeDefined();
  await user.click(button('Copy address'));
  expect(write).toHaveBeenCalledWith(ADDRESS);
  expect(screen.getByText('Address copied.', IN_TOAST)).toBeDefined();
  expect(calendar.create).toHaveBeenCalledTimes(1);
});

test('a copy that fails selects the address', async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));
  await open();
  await user.click(button('Create calendar address'));

  await user.click(button('Copy address'));

  expect(screen.getByText(/The address is selected/, IN_TOAST)).toBeDefined();
  expect(document.activeElement).toBe(field());
});

test('a later visit knows there is one, but can’t show it', async () => {
  await open(active());

  expect(screen.getByText(/made on Mar 2, 2030/)).toBeDefined();
  expect(screen.getByText(/new address comes with buttons/)).toBeDefined();
  expect(field()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Create calendar address' })).toBeNull();
});

test('replacing waits for the confirmation', async () => {
  const { calendar } = await open(active());

  await press('Replace address');
  const sheet = screen.getByRole('dialog', { name: 'Replace the calendar address?' });
  expect(within(sheet).getByText(/old address stops working at once/)).toBeDefined();
  await userEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
  expect(calendar.create).not.toHaveBeenCalled();

  await press('Replace address');
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace address' }),
  );

  await waitFor(() => expect(field()).toHaveProperty('value', ADDRESS));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('revoking waits for the confirmation, and the focus goes on', async () => {
  const { calendar } = await open(active());

  await press('Revoke address');
  const sheet = screen.getByRole('dialog', { name: 'Revoke the calendar address?' });
  await userEvent.keyboard('{Escape}');
  expect(calendar.revoke).not.toHaveBeenCalled();
  expect(sheet).toBeDefined();
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke address' }),
  );

  await waitFor(() => expect(calendar.revoke).toHaveBeenCalledTimes(1));
  expect(document.activeElement).toBe(button('Create calendar address'));
  expect(screen.getByText('The calendar address is revoked.', IN_TOAST)).toBeDefined();
});

test('a refusal leaves what was there', async () => {
  const calendar = fakeCalendar();
  calendar.create.mockRejectedValueOnce(new ServiceError('offline', 'Offline'));
  await open(calendar);

  await press('Create calendar address');

  expect(screen.getByText(/no connection/, IN_TOAST)).toBeDefined();
  expect(field()).toBeNull();
  await press('Create calendar address');
  expect(field()).not.toBeNull();
});

test('a status that can’t be read can be tried again, and the choices work meanwhile', async () => {
  const calendar = fakeCalendar();
  calendar.status.mockRejectedValueOnce(new ServiceError('offline', 'Offline'));
  const { session } = await open(calendar);

  expect(screen.getByText(/can’t be checked without a connection/)).toBeDefined();
  await userEvent.click(choice('Voucher expirations'));
  expect((await own(session))?.includeVouchers).toBe(false);
  await press('Try again');
  await screen.findByRole('button', { name: 'Create calendar address' });
});

test('renewal dates and deadlines are off until chosen, and each choice is kept', async () => {
  const { session } = await open();
  expect(choice('Credit resets').getAttribute('aria-checked')).toBe('true');
  expect(choice('Voucher expirations').getAttribute('aria-checked')).toBe('true');
  expect(choice('Card renewal dates').getAttribute('aria-checked')).toBe('false');
  expect(choice('Sign-up bonus deadlines').getAttribute('aria-checked')).toBe('false');
  expect(screen.getByText(/fetches the calendar from its own servers/)).toBeDefined();

  await userEvent.click(choice('Card renewal dates'));
  await userEvent.click(choice('Credit resets'));

  expect(await own(session)).toEqual({
    includeResets: false,
    includeVouchers: true,
    includeRenewals: true,
    includeSignupDeadlines: false,
  });
});

test('a choice that can’t be saved says so', async () => {
  const { session } = await open();
  vi.spyOn(session.repository.preferences, 'patch').mockRejectedValueOnce(new Error('refused'));

  await userEvent.click(choice('Card renewal dates'));

  expect(screen.getByText('That change couldn’t be saved.', IN_TOAST)).toBeDefined();
});

test('the demo’s address says it is made up', async () => {
  await open(createDemoService().calendar, { kind: 'demo' });
  await press('Create calendar address');

  expect(screen.getByText('This address is made up.')).toBeDefined();
  expect(screen.queryByRole('link', { name: /Calendar/ })).toBeNull();
});

test('is accessible, with an address shown and a confirmation open', async () => {
  const { calendar } = await open();
  const check = async () =>
    (
      await axe.run(document.body, {
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      })
    ).violations.map(({ id }) => id);

  expect(await check()).toEqual([]);
  await press('Create calendar address');
  expect(await check()).toEqual([]);
  await press('Pick dates to add');
  expect(await check()).toEqual([]);
  await press('Close');
  await press('Revoke address');
  expect(await check()).toEqual([]);
  expect(calendar.revoke).not.toHaveBeenCalled();
});

const SUBSCRIBE =
  'https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fapp.example.com%2Fapi%2Fcalendar%2Fmade-up-token.ics';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/143.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15';
const on = (agent: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
const link = (name: string | RegExp) => screen.queryByRole('link', { name });

test('on a computer, one link adds the calendar to Google', async () => {
  await open();
  await press('Create calendar address');

  expect(link('Add to Google Calendar')?.getAttribute('href')).toBe(SUBSCRIBE);
  expect(link('Add to Google Calendar')?.getAttribute('rel')).toBe('noreferrer');
  expect(link('Add to Apple Calendar')).toBeNull();
});

test.each([IPHONE, MAC])('Apple devices subscribe directly: %s', async (agent) => {
  on(agent);
  await open();
  await press('Create calendar address');

  expect(link('Add to Apple Calendar')?.getAttribute('href')).toBe(
    'webcal://app.example.com/api/calendar/made-up-token.ics',
  );
  // Google's calendar stays within reach.
  if (agent === MAC) expect(link('Add to Google Calendar')?.getAttribute('href')).toBe(SUBSCRIBE);
  else expect(button('Send Google Calendar link')).toBeDefined();
});

test('an Android phone sends the link on, since its calendar app can’t take it', async () => {
  on(ANDROID);
  const user = userEvent.setup();
  const share = vi.fn(() => Promise.resolve());
  Object.assign(navigator, { share });
  await open();
  await press('Create calendar address');

  expect(link('Add to Google Calendar')).toBeNull();
  await press('Send Google Calendar link');
  expect(share).toHaveBeenCalledWith({ title: 'Add to Google Calendar', url: SUBSCRIBE });

  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
  await user.click(button('Send Google Calendar link'));
  expect(write).not.toHaveBeenCalled();
  share.mockRejectedValueOnce(new Error('refused'));
  await user.click(button('Send Google Calendar link'));
  expect(write).toHaveBeenCalledWith(SUBSCRIBE);
  expect(screen.getByText(/Link copied/, IN_TOAST)).toBeDefined();
  write.mockRejectedValueOnce(new Error('refused'));
  share.mockRejectedValueOnce(new Error('refused'));
  await user.click(button('Send Google Calendar link'));
  expect(screen.getByText(/couldn’t be shared or copied/, IN_TOAST)).toBeDefined();
});

test('without a share sheet the link is copied', async () => {
  on(ANDROID);
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await open();
  await user.click(button('Create calendar address'));
  await user.click(button('Send Google Calendar link'));

  expect(write).toHaveBeenCalledWith(SUBSCRIBE);
});

test('single dates need no address, and follow the choices on the page', async () => {
  freezeToday();
  await open();
  await press('Pick dates to add');
  const dates = () => within(screen.getByRole('dialog')).getAllByRole('link');

  const names = dates().map((a) => a.getAttribute('aria-label'));
  expect(names.length).toBeGreaterThan(0);
  expect(names.join()).not.toMatch(/renews|deadline/);
  for (const a of dates()) {
    const query = new URL((a as HTMLAnchorElement).href).searchParams;
    expect(query.get('action')).toBe('TEMPLATE');
    // Only what is ahead.
    expect(Number(query.get('dates')?.slice(0, 8))).toBeGreaterThan(20300315);
  }

  await press('Close');
  await userEvent.click(choice('Sign-up bonus deadlines'));
  await press('Pick dates to add');
  expect(
    within(screen.getByRole('dialog')).getByRole('link', { name: /sign-up bonus deadline/ }),
  ).toBeDefined();
});

test('with every kind turned off it says why the list is empty', async () => {
  await open();
  await userEvent.click(choice('Credit resets'));
  await userEvent.click(choice('Voucher expirations'));
  await press('Pick dates to add');

  expect(screen.getByText(/There are no dates ahead/)).toBeDefined();
});

test('an event link holds one whole day and its details', () => {
  const href = googleEventLink({
    kind: 'reset',
    uid: 'a',
    date: '2030-12-31',
    summary: 'Example 1: 2 benefits reset',
    details: ['Dining & more', 'Travel'],
  });
  expect(Object.fromEntries(new URL(href).searchParams)).toEqual({
    action: 'TEMPLATE',
    text: 'Example 1: 2 benefits reset',
    dates: '20301231/20310101',
    trp: 'false',
    details: 'Dining & more\nTravel',
  });
});
