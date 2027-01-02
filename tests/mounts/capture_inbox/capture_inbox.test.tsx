import '../../ui/helpers.ts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ServiceError } from '../../../src/shared/api/index.ts';
import { catalogMock, freezeToday, openApp } from '../../app/session.tsx';
import { CARD, claim, fixtureHousehold, ROBIN } from '../../data/fixture.ts';
import {
  banner,
  capture,
  cardOf,
  expectNoAxeViolations,
  inboxSession,
  ledgerOf,
  offersOf,
  offline,
  sheet,
  tap,
  type,
} from './inbox.tsx';
import { IN_TOAST } from '../../ui/in-toast.ts';

vi.mock('../../../src/catalog/index.ts', () => catalogMock());

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const market = () => capture({ id: 'cap-1' });
const books = () =>
  capture({
    id: 'cap-2',
    merchant: 'Example Books',
    amountCents: 6_000,
    capturedAt: '2030-03-13T19:00:00.000Z',
  });

const USE_CREDIT = /^Use & Log: \$15 credit, Example 1/;

const openInbox = async () => {
  await screen.findByRole('complementary', { name: 'Purchases to confirm' });
  await tap('Review');
};

const logMarket = async () => {
  await tap('Confirm and log: Corner Market, $12');
  await tap(USE_CREDIT);
  await tap('Log');
};

const claimsWithId = (session: Parameters<typeof ledgerOf>[0], id: string) =>
  ledgerOf(session).filter((event) => event.eventId === id);

test('Today says how many purchases wait, and logs none of them by itself', async () => {
  const session = inboxSession([market(), books()]);
  openApp('/', session);
  await waitFor(() => expect(banner()?.textContent).toContain('2 purchases to confirm'));
  expect(ledgerOf(session)).toHaveLength(3);
  expect(session.resolve).not.toHaveBeenCalled();

  await tap('Review');
  expect(sheet().getByText('Corner Market')).toBeDefined();
  expect(sheet().getByText('Example Books')).toBeDefined();
  await expectNoAxeViolations();
});

test('an empty inbox shows no banner', async () => {
  const session = inboxSession([]);
  openApp('/', session);
  await screen.findByRole('heading', { level: 1, name: 'Today' });
  await waitFor(() => expect(session.list).toHaveBeenCalled());
  expect(banner()).toBeNull();
});

test('confirming logs the credit on the day of the purchase, under the id of the capture', async () => {
  const session = inboxSession([market()]);
  openApp('/', session);
  await openInbox();
  await tap('Confirm and log: Corner Market, $12');
  const card = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Card' });
  expect(card.value).toBe(CARD);
  await expectNoAxeViolations();
  await tap(USE_CREDIT);
  await tap('Log');

  expect(claimsWithId(session, 'cap-1')).toMatchObject([
    {
      type: 'claim',
      benefitId: 'dining-credit',
      claimedOn: '2030-03-14',
      periodKey: '2030-03',
      amountCents: 1_200,
      spend: { cents: 1_200, signupBonus: true, periodKeys: ['2030', 'CY2030'] },
    },
  ]);
  await waitFor(() => expect(session.resolve).toHaveBeenCalledWith('cap-1', 'confirmed'));
  await screen.findByText('Nothing to confirm');
  expect(banner()).toBeNull();
});

test('a lost answer leaves it marked as logged, and it is never logged twice', async () => {
  const session = inboxSession([market()]);
  session.resolve.mockImplementationOnce(offline);
  openApp('/', session);
  await openInbox();
  await logMarket();

  await screen.findByText('Logged. It leaves the inbox once the server can be reached.');
  expect(screen.queryByRole('button', { name: /^Confirm and log/ })).toBeNull();
  expect(banner()).toBeNull();

  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  await screen.findByText('Nothing to confirm');
  expect(session.resolve).toHaveBeenCalledTimes(2);
  expect(claimsWithId(session, 'cap-1')).toHaveLength(1);
  expect((await cardOf(session, CARD))?.spendByPeriod?.['2030']?.cents).toBe(101_200);
});

test('a capture that the ledger already has is only taken out of the inbox', async () => {
  const data = fixtureHousehold();
  data.ledger.push(claim({ eventId: 'cap-1', claimedOn: '2030-03-14', amountCents: 500 }));
  const session = inboxSession([market()], data);
  openApp('/', session);
  await waitFor(() => expect(session.resolve).toHaveBeenCalledWith('cap-1', 'confirmed'));
  expect(banner()).toBeNull();
  expect(claimsWithId(session, 'cap-1')).toHaveLength(1);
});

test('not_found on the way out means it is done', async () => {
  const session = inboxSession([market()]);
  session.resolve.mockImplementation(() =>
    Promise.reject(new ServiceError('not_found', 'This purchase is no longer in the inbox.')),
  );
  openApp('/', session);
  await openInbox();
  await logMarket();
  await screen.findByText('Nothing to confirm');
});

test('a purchase that counts only as spend is not counted again after a lost answer', async () => {
  const first = inboxSession([market()]);
  first.resolve.mockImplementation(offline);
  openApp('/', first);
  await openInbox();
  await tap('Confirm and log: Corner Market, $12');
  await tap(/^Log spend: No credit or offer/);
  await tap('Log');
  await screen.findByText('Logged. It leaves the inbox once the server can be reached.');
  expect((await cardOf(first, CARD))?.spendByPeriod?.['2030']?.cents).toBe(101_200);
  expect(ledgerOf(first)).toHaveLength(3);
});

test('this device remembers what it counted as spend, after the app is opened again', async () => {
  localStorage.setItem(
    `bena:captures-logged:household-1/${ROBIN}`,
    '[{"id":"cap-1","saved":true}]',
  );
  const session = inboxSession([market()]);
  openApp('/', session);
  await waitFor(() => expect(session.resolve).toHaveBeenCalledWith('cap-1', 'confirmed'));
  expect(ledgerOf(session)).toHaveLength(3);
});

test('an offer is redeemed on the day of the purchase, on the card that is picked', async () => {
  const { card: _card, ...unnamed } = books();
  const session = inboxSession([unnamed]);
  openApp('/', session);
  await openInbox();
  await tap('Confirm and log: Example Books, $60');
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Card' }).value).toBe('');
  expect(screen.queryByRole('button', { name: /^Use & Log/ })).toBeNull();
  await type('Card', CARD);
  await tap(/^Use & Log: \$10 back at Example Books/);
  await tap('Log');

  expect(await offersOf(session)).toMatchObject([{ status: 'redeemed', redeemedOn: '2030-03-13' }]);
  expect((await cardOf(session, CARD))?.signupBonus?.spend.cents).toBe(106_000);
  await waitFor(() => expect(session.resolve).toHaveBeenCalledWith('cap-2', 'confirmed'));

  await tap('Undo');
  await waitFor(async () => expect(await offersOf(session)).toMatchObject([{ status: 'added' }]));
  expect((await cardOf(session, CARD))?.signupBonus?.spend.cents).toBe(100_000);
});

test('a purchase from last month lands in last month', async () => {
  const session = inboxSession([capture({ id: 'cap-1', capturedAt: '2030-02-20T19:00:00.000Z' })]);
  openApp('/', session);
  await openInbox();
  await logMarket();
  expect(claimsWithId(session, 'cap-1')).toMatchObject([
    { periodKey: '2030-02', claimedOn: '2030-02-20', amountCents: 1_200 },
  ]);
});

test('dismissing asks first, logs nothing, and moves on to the next one', async () => {
  const session = inboxSession([market(), books()]);
  openApp('/', session);
  await openInbox();

  await tap('Dismiss: Corner Market, $12');
  expect(document.activeElement?.textContent).toBe('Keep it');
  expect(session.resolve).not.toHaveBeenCalled();
  await tap('Keep it');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Dismiss: Corner Market, $12');

  await tap('Dismiss: Corner Market, $12');
  await tap('Dismiss it');
  expect(session.resolve).toHaveBeenCalledWith('cap-1', 'dismissed');
  expect(screen.queryByText('Corner Market')).toBeNull();
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Confirm and log: Example Books, $60',
  );
  expect(ledgerOf(session)).toHaveLength(3);
});

test('a dismissal that doesn’t reach the server keeps the purchase', async () => {
  const session = inboxSession([market()]);
  session.resolve.mockImplementationOnce(offline);
  openApp('/', session);
  await openInbox();
  await tap('Dismiss: Corner Market, $12');
  await tap('Dismiss it');
  expect(
    screen.getByText('That didn’t work. Check your connection and try again.', IN_TOAST),
  ).toBeDefined();
  expect(sheet().getByText('Corner Market')).toBeDefined();
});

test('focus follows the steps and returns to the page when the inbox is done with', async () => {
  const session = inboxSession([market()]);
  openApp('/', session);
  await openInbox();
  await tap('Confirm and log: Corner Market, $12');
  expect(document.activeElement?.textContent).toBe('Back to the list');
  await tap('Back to the list');
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    'Confirm and log: Corner Market, $12',
  );
  await logMarket();
  await screen.findByText('Nothing to confirm');
  expect(document.activeElement).not.toBe(document.body);
  await tap('Close');
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
});

test('Escape closes the inbox', async () => {
  openApp('/', inboxSession([market()]));
  await openInbox();
  await act(async () => {
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a full inbox says that phones are refused, and shows the rest on request', async () => {
  const many = Array.from({ length: 200 }, (_, i) =>
    capture({ id: `cap-${i}`, merchant: `Shop ${i}` }),
  );
  openApp('/', inboxSession(many));
  await openInbox();
  expect(sheet().getByText(/A phone with 200 waiting can’t send more/)).toBeDefined();
  expect(sheet().getAllByRole('button', { name: /^Confirm and log/ })).toHaveLength(30);
  await tap('Show more (170 left)');
  expect(sheet().getAllByRole('button', { name: /^Confirm and log/ })).toHaveLength(60);
});

test('without a connection there is no banner, and it is read once the connection is back', async () => {
  const session = inboxSession([market()]);
  session.list.mockImplementationOnce(offline);
  openApp('/', session);
  await screen.findByRole('heading', { level: 1, name: 'Today' });
  await waitFor(() => expect(session.list).toHaveBeenCalled());
  expect(banner()).toBeNull();
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  await screen.findByRole('complementary', { name: 'Purchases to confirm' });
});

test('the banner is on Today alone', async () => {
  const session = inboxSession([market()]);
  openApp('/settings', session);
  await screen.findByRole('heading', { level: 1, name: 'Settings' });
  await waitFor(() => expect(session.list).toHaveBeenCalled());
  await act(async () => {});
  expect(banner()).toBeNull();
});
