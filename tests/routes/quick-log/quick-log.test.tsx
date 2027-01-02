import '../../ui/helpers.ts';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../../src/app/app.tsx';
import { handoff, takeFromAddress } from '../../../src/routes/quick-log/handoff.ts';
import { catalogMock, freezeToday, openApp, testMethod } from '../../app/session.tsx';
import {
  cardOf,
  expectNoAxeViolations,
  inboxSession,
  ledgerOf,
  offline,
  tap,
} from '../../mounts/capture_inbox/inbox.tsx';
import { CARD } from '../../data/fixture.ts';

vi.mock('../../../src/catalog/index.ts', () => catalogMock());

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  handoff.clear();
  sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const LINK = '/quick-log#merchant=Corner%20Market&amount=%2412.00&card=Example%201';
const heading = () => screen.findByRole('heading', { level: 1, name: 'Quick log' });

test('without anything brought it is the Which Card helper, ready to type', async () => {
  openApp('/quick-log', inboxSession([]));
  await heading();
  const input = screen.getByRole('textbox', { name: 'Shop or purchase' });
  expect(document.activeElement).toBe(input);
  await expectNoAxeViolations();
});

test('a query string is not read', async () => {
  openApp('/quick-log?merchant=Corner%20Market&amount=12', inboxSession([]));
  await heading();
  expect(screen.queryByText('From your phone')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Shop or purchase' })).toBeDefined();
});

test('what a link brought is shown, leaves the address, and is logged only when confirmed', async () => {
  const session = inboxSession([]);
  openApp(LINK, session);
  await heading();
  expect(screen.getByText('From your phone').parentElement?.textContent).toContain(
    'Corner Market · $12',
  );
  expect(location.hash).toBe('');
  expect(location.pathname).toBe('/quick-log');
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Card' }).value).toBe(CARD);
  expect(ledgerOf(session)).toHaveLength(3);
  await expectNoAxeViolations();

  await tap(/^Use & Log: \$15 credit/);
  expect(ledgerOf(session)).toHaveLength(3);
  await tap('Log');

  expect(ledgerOf(session).at(-1)).toMatchObject({ amountCents: 1_200, claimedOn: '2030-03-15' });
  expect((await cardOf(session, CARD))?.spendByPeriod?.['2030']?.cents).toBe(101_200);
  // Logged, so it is gone, and the helper is ready for the next one.
  expect(screen.queryByText('From your phone')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Shop or purchase' })).toBeDefined();
});

test('it works without a connection', async () => {
  const session = inboxSession([]);
  session.list.mockImplementation(offline);
  openApp(LINK, session);
  await heading();
  await tap(/^Log spend: No credit or offer/);
  await tap('Log');
  await waitFor(async () =>
    expect((await cardOf(session, CARD))?.spendByPeriod?.['2030']?.cents).toBe(101_200),
  );
});

test('Discard drops it without logging', async () => {
  const session = inboxSession([]);
  openApp(LINK, session);
  await heading();
  await tap('Discard');
  expect(screen.queryByText('From your phone')).toBeNull();
  expect(ledgerOf(session)).toHaveLength(3);
  expect(sessionStorage.getItem('bena:quick-log')).toBeNull();
});

test('markup in a link is only text', async () => {
  const merchant = '<img src=x onerror="window.hacked=true">';
  openApp(
    `/quick-log#merchant=${encodeURIComponent(merchant)}&amount=-5&card=%3Cscript%3E`,
    inboxSession([]),
  );
  await heading();
  expect(screen.getByText('From your phone').parentElement?.textContent).toContain(merchant);
  expect(document.querySelector('main img, main script')).toBeNull();
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Card' }).value).toBe('');
});

test('the fragment leaves the address before signing in, and waits', async () => {
  history.replaceState(null, '', LINK);
  // As the app does while it loads.
  takeFromAddress();
  expect(location.hash).toBe('');
  expect(sessionStorage.getItem('bena:quick-log')).toContain('Corner Market');

  render(<App methods={[testMethod(inboxSession([]), { resumes: false })]} />);
  await screen.findByRole('button', { name: 'Sign in for the test' });
  await tap('Sign in for the test');
  await heading();
  expect(screen.getByText('From your phone')).toBeDefined();
  expect(sessionStorage.getItem('bena:quick-log')).toBeNull();
});

test('what waited through a page load is taken once', () => {
  sessionStorage.setItem('bena:quick-log', '{"merchant":"Corner Market","amountCents":1200}');
  expect(handoff.get()).toEqual({ merchant: 'Corner Market', amountCents: 1_200 });
  expect(sessionStorage.getItem('bena:quick-log')).toBeNull();
});

test('another link while the app is open replaces what was there', async () => {
  openApp(LINK, inboxSession([]));
  await heading();
  await act(async () => {
    history.replaceState(null, '', '/quick-log#merchant=Bakery&amount=3');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(screen.getByText('From your phone').parentElement?.textContent).toContain('Bakery · $3');
  expect(location.hash).toBe('');
});
