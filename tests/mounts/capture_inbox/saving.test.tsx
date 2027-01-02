// A confirmed purchase leaves the server's inbox once it is saved, and no sooner.
import '../../ui/helpers.ts';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { catalogMock, freezeToday, openApp } from '../../app/session.tsx';
import { CARD, ROBIN } from '../../data/fixture.ts';
import { holdWrites } from './held-writes.ts';
import {
  banner,
  capture,
  cardOf,
  inboxSession,
  ledgerOf,
  offersOf,
  offline,
  tap,
  type InboxSession,
} from './inbox.tsx';
import { IN_TOAST } from '../../ui/in-toast.ts';

vi.mock('../../../src/catalog/index.ts', () => catalogMock());

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const MARKS = `bena:captures-logged:household-1/${ROBIN}`;
const SAVING = 'Logged. It leaves the inbox once it is saved.';
const REFUSED = 'That could not be saved. It is back in the inbox.';
const UNKNOWN = /^The app closed before this was saved/;
const CONFIRM = 'Confirm and log: Corner Market, $12';

const market = () => capture({ id: 'cap-1' });
const marks = (key = MARKS): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');
const claims = (session: InboxSession) =>
  ledgerOf(session).filter((event) => event.eventId === 'cap-1');
const spent = async (session: InboxSession) =>
  (await cardOf(session, CARD))?.spendByPeriod?.['2030']?.cents;

const openInbox = async () => {
  await screen.findByRole('complementary', { name: 'Purchases to confirm' });
  await tap('Review');
};
/** Settings opens the same inbox when Today has no banner for it. */
const openFromSettings = async (session: InboxSession) => {
  openApp('/settings/capture', session);
  await screen.findByRole('button', { name: 'Open the inbox (1)' });
  await tap('Open the inbox (1)');
};
const logCredit = async () => {
  await tap(CONFIRM);
  await tap(/^Use & Log: \$15 credit, Example 1/);
  await tap('Log');
};
const logSpend = async () => {
  await tap(CONFIRM);
  await tap(/^Log spend: No credit or offer/);
  await tap('Log');
};

test.each([
  ['a credit', logCredit],
  ['spend alone', logSpend],
])('%s stays in the server’s inbox until it is saved', async (_what, log) => {
  const session = inboxSession([market()]);
  const server = holdWrites(session);
  openApp('/', session);
  await openInbox();
  await log();

  expect(screen.getByText(SAVING)).toBeDefined();
  expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull();
  expect(banner()).toBeNull();
  expect(session.resolve).not.toHaveBeenCalled();

  await act(async () => server.accept());
  await screen.findByText('Nothing to confirm');
  expect(session.resolve).toHaveBeenCalledExactlyOnceWith('cap-1', 'confirmed');
  expect(await spent(session)).toBe(101_200);
});

test.each([
  ['a credit', logCredit],
  ['spend alone', logSpend],
])(
  '%s that the server refuses is back in the list, and can be logged again',
  async (_what, log) => {
    const session = inboxSession([market()]);
    const server = holdWrites(session);
    openApp('/', session);
    await openInbox();
    await log();
    await act(async () => server.refuse());

    expect(await screen.findByRole('button', { name: CONFIRM })).toBeDefined();
    expect(screen.getByText(REFUSED, IN_TOAST)).toBeDefined();
    // What was never saved can't be taken back.
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(session.resolve).not.toHaveBeenCalled();
    expect(marks() ?? []).toEqual([]);

    await log();
    await act(async () => server.accept());
    await screen.findByText('Nothing to confirm');
    expect(await spent(session)).toBe(101_200);
  },
);

test('a refused purchase puts its offer back too', async () => {
  const session = inboxSession([
    capture({ id: 'cap-1', merchant: 'Example Books', amountCents: 6_000 }),
  ]);
  const server = holdWrites(session);
  openApp('/', session);
  await openInbox();
  await tap('Confirm and log: Example Books, $60');
  await tap(/^Use & Log: \$10 back at Example Books/);
  await tap('Log');
  expect(await offersOf(session)).toMatchObject([{ status: 'redeemed' }]);
  await act(async () => server.refuse());
  await screen.findByRole('button', { name: 'Confirm and log: Example Books, $60' });
  expect(await offersOf(session)).toMatchObject([{ status: 'added' }]);
  expect(session.resolve).not.toHaveBeenCalled();
});

test('after a restart, a claim that still waits can’t be confirmed again, and leaves once it is saved', async () => {
  const session = inboxSession([market()]);
  const server = holdWrites(session, { eventId: 'cap-1', claimedOn: '2030-03-14' });
  await openFromSettings(session);
  await screen.findByText(SAVING);
  expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull();
  expect(session.resolve).not.toHaveBeenCalled();

  await act(async () => server.accept());
  await screen.findByText('Nothing to confirm');
  expect(session.resolve).toHaveBeenCalledExactlyOnceWith('cap-1', 'confirmed');
  expect(claims(session)).toHaveLength(1);
});

test('after a restart, a claim that the server then refuses is back in the list', async () => {
  const session = inboxSession([market()]);
  const server = holdWrites(session, { eventId: 'cap-1', claimedOn: '2030-03-14' });
  await openFromSettings(session);
  await screen.findByText(SAVING);
  await act(async () => server.refuse());
  await screen.findByRole('button', { name: CONFIRM });
  expect(session.resolve).not.toHaveBeenCalled();
});

test('a refusal that the ledger shows late never resolves the purchase', async () => {
  const session = inboxSession([market()]);
  const server = holdWrites(session, { eventId: 'cap-1', claimedOn: '2030-03-14' });
  // The writes are answered, and the list still has the refused claim.
  vi.spyOn(session.repository.ledger, 'between').mockResolvedValue([]);
  await openFromSettings(session);
  await screen.findByText(SAVING);
  await act(async () => server.setSync('synced'));
  await waitFor(() => expect(session.repository.ledger.between).toHaveBeenCalled());
  await act(async () => {});
  expect(session.resolve).not.toHaveBeenCalled();
});

test('spend that a restart left without an answer is put to the member', async () => {
  localStorage.setItem(MARKS, '[{"id":"cap-1","saved":false}]');
  const session = inboxSession([market()]);
  const server = holdWrites(session);
  await openFromSettings(session);
  await screen.findByText(SAVING);
  expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull();

  await act(async () => server.setSync('synced'));
  await screen.findByText(UNKNOWN);
  expect(screen.getByRole('button', { name: CONFIRM })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Dismiss: Corner Market, $12' })).toBeDefined();
  expect(session.resolve).not.toHaveBeenCalled();
});

test('another tab’s answer counts here too', async () => {
  localStorage.setItem(MARKS, '[{"id":"cap-1","saved":false}]');
  const session = inboxSession([market()]);
  holdWrites(session);
  await openFromSettings(session);
  await screen.findByText(SAVING);
  localStorage.setItem(MARKS, '[{"id":"cap-1","saved":true}]');
  await act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: MARKS }));
  });
  await screen.findByText('Nothing to confirm');
  expect(session.resolve).toHaveBeenCalledWith('cap-1', 'confirmed');
});

test('what was logged as spend is remembered per household and member, and only the newest', async () => {
  const old = Array.from({ length: 500 }, (_, i) => ({ id: `old-${i}`, saved: true }));
  localStorage.setItem(MARKS, JSON.stringify(old));
  const session = inboxSession([market()]);
  session.resolve.mockImplementation(offline);
  openApp('/', session);
  await openInbox();
  await logSpend();
  await screen.findByText('Logged. It leaves the inbox once the server can be reached.');
  const kept = marks() as unknown[];
  expect(kept).toHaveLength(500);
  expect(kept[0]).toEqual({ id: 'old-1', saved: true });
  expect(kept.at(-1)).toEqual({ id: 'cap-1', saved: true });
});

test.each([
  ['the shared record of an earlier version', 'bena:captures-logged', '["cap-1"]'],
  ['another member’s', 'bena:captures-logged:household-1/jamie', '[{"id":"cap-1","saved":true}]'],
  ['another household’s', `bena:captures-logged:other/${ROBIN}`, '[{"id":"cap-1","saved":true}]'],
])('%s hides nothing here', async (_whose, key, stored) => {
  localStorage.setItem(key, stored);
  const session = inboxSession([market()]);
  openApp('/', session);
  await screen.findByRole('complementary', { name: 'Purchases to confirm' });
  expect(session.resolve).not.toHaveBeenCalled();
  expect(localStorage.getItem('bena:captures-logged')).toBeNull();
});
