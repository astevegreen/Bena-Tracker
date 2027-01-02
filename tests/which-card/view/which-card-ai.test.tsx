// The checkout helper with the Worker's AI behind it, and without.
import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import { ServiceError, type AiStatus, type PurchaseAnswer } from '../../../src/shared/api/index.ts';
import type { LearnedAlias } from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import { WhichCard } from '../../../src/which-card/view/which-card.tsx';
import { freezeToday, testSession, type TestSession } from '../../app/session.tsx';
import { aiService, later, OFF, ON } from '../../data/ai-service.ts';
import { catalog, household } from '../fixture.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

const likely = (categoryId: string, probability: number): PurchaseAnswer => ({
  categories: [{ categoryId, probability }],
});

async function open(
  interpretPurchase: () => Promise<PurchaseAnswer> = () => Promise.resolve(likely('movies', 0.9)),
  status: AiStatus | (() => Promise<AiStatus>) = ON,
  over: (session: TestSession) => void = () => undefined,
) {
  const { service, ai } = aiService(status, { interpretPurchase });
  const session = testSession(household(), { service });
  over(session);
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <WhichCard />
      </SessionProvider>
    </ToastProvider>,
  );
  await act(async () => undefined);
  const aliases = () => {
    let now: readonly LearnedAlias[] = [];
    session.repository.aliases.watch((value) => (now = value))();
    return now.map(({ id }) => id).filter((id) => id !== 'corner bakery');
  };
  return { ai, aliases };
}

const box = () => screen.getByRole('textbox', { name: 'Shop or purchase' });
const type = (text: string) =>
  act(async () => {
    fireEvent.change(box(), { target: { value: text } });
  });
const tap = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
/** Longer than typing has to rest. */
const rest = () => act(() => new Promise((resolve) => setTimeout(resolve, 500)));
const status = () => screen.getByRole('status').textContent;

test('without AI nothing is asked, and nothing about it is on screen', async () => {
  const { ai } = await open(undefined, { ...OFF, dining: true });
  await type('xylophone shop');
  await rest();
  expect(ai.interpretPurchase).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toMatch(/\bAI\b|Google/);
  expect(status()).toContain('Not a shop or category the app knows');
});

test('the box says where unknown words go, and a guess is called one and can be changed', async () => {
  const { aliases } = await open();
  const described = document.getElementById(box().getAttribute('aria-describedby') ?? '');
  expect(described?.textContent).toMatch(/Google.*Leave out anything private/);
  await type('$20 xylophone shop');
  expect(await screen.findByText('Interpreted as: Movies (AI guess)')).toBeDefined();
  expect(aliases()).toEqual(['xylophone shop']);

  // The next look comes from the saved phrase, and is still a guess.
  await type('');
  await type('xylophone shop');
  expect(status()).toBe('Interpreted as: Movies (AI guess)');
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations).toEqual([]);

  await tap('Change');
  const choices = screen.getByRole('group', { name: 'Which category is it?' });
  await act(async () => {
    fireEvent.click(within(choices).getByRole('button', { name: 'Groceries' }));
  });
  expect(status()).toBe('Interpreted as: Groceries');
});

test('nothing is sent while the screen doesn’t say so, whatever the Worker would answer by now', async () => {
  let answer: () => Promise<AiStatus> = () => Promise.reject(new ServiceError('unavailable', 'x'));
  const { ai } = await open(undefined, () => answer());
  answer = () => Promise.resolve(ON);
  await type('xylophone shop');
  await rest();
  expect(document.body.textContent).not.toContain('Google');
  expect(ai.interpretPurchase).not.toHaveBeenCalled();
});

test('a phrase is not sent while the saved ones are unknown', async () => {
  const { ai } = await open(undefined, ON, (session) => {
    vi.spyOn(session.repository.aliases, 'watch').mockReturnValue(() => undefined);
  });
  await type('corner bakery');
  await rest();
  expect(ai.interpretPurchase).not.toHaveBeenCalled();
});

test('an answer below the saving line is shown and not saved', async () => {
  const { aliases } = await open(() => Promise.resolve(likely('movies', 0.79)));
  await type('xylophone shop');
  expect(await screen.findByText('Interpreted as: Movies (AI guess)')).toBeDefined();
  expect(aliases()).toEqual([]);
});

test('an answer for words that are gone is dropped', async () => {
  const slow = later<PurchaseAnswer>();
  const { ai, aliases } = await open(() => slow.promise);
  await type('xylophone shop');
  await rest();
  expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
  await type('coffee');
  const before = status();
  await act(async () => slow.resolve(likely('movies', 0.9)));
  expect(status()).toBe(before);
  expect(aliases()).toEqual([]);
});

test('a late answer leaves a form that someone is filling in', async () => {
  const slow = later<PurchaseAnswer>();
  const { aliases } = await open(() => slow.promise);
  await type('xylophone shop');
  await rest();
  await tap('Log spend: 1x PTS on everything else, Dining 1');
  const amount = screen.getByRole<HTMLInputElement>('textbox', { name: 'Purchase amount' });
  await act(async () => {
    fireEvent.change(amount, { target: { value: '12' } });
  });
  await act(async () => slow.resolve(likely('movies', 0.9)));
  expect(amount.isConnected).toBe(true);
  expect(amount.value).toBe('12');
  expect(aliases()).toEqual([]);

  // It waited, and is not lost.
  await tap('Cancel');
  expect(status()).toBe('Interpreted as: Movies (AI guess)');
  expect(aliases()).toEqual(['xylophone shop']);
});

test('a used-up day is said once, and the chips and the local answer go on', async () => {
  const { ai } = await open(() => Promise.reject(new ServiceError('limit_reached', 'x')));
  await type('xylophone shop');
  await rest();
  expect(screen.getAllByText(/AI guesses are used up/).length).toBeGreaterThan(0);
  await tap('Dismiss');
  await type('marimba shop');
  await rest();
  expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
  expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
  await tap('Dining');
  expect(screen.getByText('3x PTS on dining')).toBeDefined();
});

test.each(['offline', 'unavailable', 'unauthenticated'] as const)(
  '%s is not worth a word: the local answer stays',
  async (code) => {
    const { ai } = await open(() => Promise.reject(new ServiceError(code, 'x')));
    await type('xylophone shop');
    await rest();
    expect(status()).toContain('Not a shop or category the app knows');
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    await rest();
    expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
  },
);
