import '../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useClaims, type ClaimActions } from '../../src/data/claims.ts';
import { useBenefitStates, useToday } from '../../src/data/hooks.ts';
import { SessionProvider } from '../../src/data/session-context.tsx';
import type { ClaimEvent } from '../../src/shared/domain/index.ts';
import { spendApplied } from '../../src/shared/ledger/spend.ts';
import type { BenefitState } from '../../src/shared/ledger/states.ts';
import { ToastProvider } from '../../src/ui/index.ts';
import { freezeToday, testCatalog, testSession, type TestSession } from '../app/session.tsx';
import { CARD, TODAY } from './fixture.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

let claims: ClaimActions | null;
let dining: BenefitState | undefined;
let today: string | undefined;
function Probe() {
  claims = useClaims();
  today = useToday().value;
  dining = useBenefitStates().value?.find((s) => s.benefit.id === 'dining-credit');
  return null;
}

async function open(session: TestSession = testSession()) {
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog: testCatalog, signOut: session.signOut }}>
        <Probe />
      </SessionProvider>
    </ToastProvider>,
  );
  await waitFor(() => expect(claims && dining).toBeTruthy());
  return session;
}
/** What the card has spent in the year: a claim and its undo move it together with what is left. */
async function spent({ repository }: TestSession) {
  const cards = await new Promise<Parameters<Parameters<typeof repository.cards.watch>[0]>[0]>(
    (resolve) => void repository.cards.watch(resolve),
  );
  return cards.find((c) => c.id === CARD)?.spendByPeriod?.CY2030?.cents;
}
const now = () => {
  if (!claims || !dining) throw new Error('Not ready');
  return { claims, dining };
};
const log = async (...rest: [Parameters<ClaimActions['log']>[1]?]): Promise<ClaimEvent> =>
  act(async () => now().claims.log(now().dining, ...rest));
const undo = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  });

/** A purchase, which is often more than the credit it uses. */
const purchase = (cents: number) => ({ spend: spendApplied(now().dining.card, TODAY, cents) });

test('logging takes what is left, today, with its purchase, and Undo takes both back', async () => {
  const session = await open();
  const claim = await log(purchase(4_000));
  expect(claim).toMatchObject({ amountCents: 1_500, claimedOn: TODAY, periodKey: '2030-03' });
  expect(dining?.remainingCents).toBe(0);
  expect(await spent(session)).toBe(104_000);
  await undo();
  expect(dining?.remainingCents).toBe(1_500);
  expect(await spent(session)).toBe(100_000);
});

test('a part can be logged without a purchase, and a correction replaces it', async () => {
  const session = await open();
  const claim = await log({ amountCents: 400 });
  expect(dining?.remainingCents).toBe(1_100);
  expect(await spent(session)).toBe(100_000);
  const input = { amountCents: 600, ...purchase(2_000) };
  await act(async () => now().claims.replace(claim, now().dining, input));
  expect(dining?.remainingCents).toBe(900);
  expect(await spent(session)).toBe(102_000);
});

test('a correction keeps what it does not name', async () => {
  const session = await open();
  const spend = spendApplied(now().dining.card, TODAY, 4_000);
  const claim = await log({ amountCents: 1_000, status: 'pending', notes: 'lunch', spend });
  await act(async () => now().claims.replace(claim, now().dining, { status: 'claimed' }));
  const corrected = dining?.claims.find((c) => c.notes === 'lunch');
  expect(corrected?.eventId).not.toBe(claim.eventId);
  expect(corrected).toEqual({ ...claim, status: 'claimed', eventId: corrected?.eventId });
  expect(dining).toMatchObject({ pendingCents: 0, remainingCents: 500 });
  expect(await spent(session)).toBe(104_000);
});

test('a correction to another year moves its purchase there', async () => {
  await open();
  const claim = await log({ amountCents: 1_000, ...purchase(4_000) });
  let moved: ClaimEvent | undefined;
  await act(async () => {
    moved = now().claims.replace(claim, now().dining, { claimedOn: '2029-12-31' });
  });
  expect(moved).toMatchObject({
    amountCents: 1_000,
    periodKey: '2029-12',
    spend: spendApplied(now().dining.card, '2029-12-31', 4_000),
  });
  expect(moved?.spend?.periodKeys).toContain('2029');
  expect(dining?.remainingCents).toBe(1_500);
});

test('a purchase moved by a day still counts toward the bonus it completed', async () => {
  const session = await open();
  const claim = await log({ amountCents: 1_000, ...purchase(4_000) });
  await act(async () => session.repository.cards.patchSignupBonus(CARD, { completed: true }));
  expect(now().dining.card.signupBonus).toMatchObject({ completed: true });
  await act(async () => now().claims.replace(claim, now().dining, { claimedOn: '2030-03-14' }));
  expect(now().dining.card.signupBonus?.spend.cents).toBe(104_000);
});

test('a claim that is not saved says so', async () => {
  const session = testSession();
  const { ledger } = session.repository;
  const append = ledger.append.bind(ledger);
  await open(session);
  vi.spyOn(ledger, 'append').mockImplementation((draft) => {
    const logged = append(draft);
    return { ...logged, saved: Promise.reject(new Error('denied')) };
  });
  await log();
  expect(screen.getByText('That could not be saved.')).toBeDefined();
});

test('today changes at midnight where the household lives', async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  // 23:59 in New York, which is already the 16th in UTC.
  vi.setSystemTime(new Date('2030-03-16T03:59:00Z'));
  await open();
  expect(today).toBe('2030-03-15');
  act(() => {
    vi.advanceTimersByTime(90_000);
  });
  expect(today).toBe('2030-03-16');
});
