import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { Watchable } from '../../../src/data/watchable.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import type { Interpretation, Interpreter } from '../../../src/which-card/interpreter.ts';
import { WhichCard } from '../../../src/which-card/view/which-card.tsx';
import { freezeToday, openApp, testSession, type TestSession } from '../../app/session.tsx';
import { catalog, household } from '../fixture.ts';

vi.mock('../../../src/catalog/index.ts', async () => {
  const fixture = await import('../fixture.ts');
  return { loadCatalog: () => Promise.resolve(fixture.catalog) };
});

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function read<T>(source: Watchable<T>): T {
  const seen: T[] = [];
  source.watch((value) => seen.push(value))();
  return seen[0] as T;
}

const cardIn = (session: TestSession, id: string) =>
  read(session.repository.cards).find((c) => c.id === id);
const yearSpend = (session: TestSession, id: string) =>
  cardIn(session, id)?.spendByPeriod?.['2030']?.cents ?? 0;
const claims = (session: TestSession) => read(session.repository.ledger.since('2029-01-01'));
const offerState = (session: TestSession) => read(session.repository.offers)[0]?.status;

const tap = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const type = (text: string) =>
  act(async () => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Shop or purchase' }), {
      target: { value: text },
    });
  });

const amount = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Purchase amount' });
const enter = (value: string) =>
  act(async () => {
    fireEvent.change(amount(), { target: { value } });
  });

async function open() {
  const session = testSession(household());
  openApp('/which-card', session);
  await screen.findByRole('textbox', { name: 'Shop or purchase' });
  return session;
}

describe('the helper', () => {
  test('the shortcut address opens it, ready to type', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Which card?' })).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Shop or purchase' }));
    expect(screen.getByText('Type a shop or tap a category.')).toBeDefined();
  });

  test('a chip answers, and tapping it again clears the answer', async () => {
    await open();
    await tap('Dining');
    expect(screen.getByRole('status').textContent).toBe('For: Dining');
    expect(screen.getByText('$25 credit, resets Apr 1')).toBeDefined();
    expect(screen.getByText('3x PTS on dining')).toBeDefined();
    await tap('Dining');
    expect(screen.queryByText('3x PTS on dining')).toBeNull();
  });

  test('beaten cards wait behind Show all cards', async () => {
    await open();
    await tap('Dining');
    expect(screen.queryByText('Travel 1')).toBeNull();
    await tap('Show all cards');
    expect(screen.getByText('Travel 1')).toBeDefined();
    await tap('Show the top cards only');
    expect(screen.queryByText('Travel 1')).toBeNull();
  });

  test('a card that is not with the member says who carries it', async () => {
    await open();
    await tap('Dining');
    await tap('Show all cards');
    const rows = (label: string) =>
      screen.getAllByText(label).map((found) => found.closest('li')?.textContent);
    for (const row of rows('Travel 1')) expect(row).toContain('Jamie carries this card');
    for (const row of rows('Cash 1')) expect(row).toContain('Nobody carries this card');
    for (const row of rows('Dining 1')) expect(row).not.toMatch(/carr(y|ies) this card/);
  });

  test('perks on a card that match are listed', async () => {
    await open();
    await type('lounge');
    const perks = screen.getByRole('region', { name: 'Perks on your cards' });
    expect(perks.textContent).toContain('Sample Airport Club · Dining 1');
  });
});

describe('logging', () => {
  test('a credit and its spend are logged together, and Undo takes both back', async () => {
    const session = await open();
    await type('coffee');
    await tap('Use & Log: $25 credit, resets Apr 1, Dining 1');
    expect(amount().value).toBe('25');
    expect(document.activeElement).toBe(amount());
    await enter('40');
    expect(screen.getByText('Uses $25 of the credit and counts $40 as spend.')).toBeDefined();
    await tap('Log');

    expect(screen.getByText('Logged $25 · Dining credit')).toBeDefined();
    expect(screen.queryByText('$25 credit, resets Apr 1')).toBeNull();
    expect(claims(session)).toMatchObject([
      { type: 'claim', amountCents: 2_500, spend: { cents: 4_000 } },
    ]);
    expect(yearSpend(session, 'dining')).toBe(4_000);

    await tap('Undo');
    expect(await screen.findByText('$25 credit, resets Apr 1')).toBeDefined();
    expect(yearSpend(session, 'dining')).toBe(0);
  });

  test('an amount in the phrase fills the form, and a smaller one uses part of the credit', async () => {
    const session = await open();
    await type('$10 coffee');
    await tap('Use & Log: $25 credit, resets Apr 1, Dining 1');
    expect(amount().value).toBe('10');
    await tap('Log');
    expect(claims(session)).toMatchObject([{ amountCents: 1_000, spend: { cents: 1_000 } }]);
    expect(screen.getByText('$15 credit, resets Apr 1')).toBeDefined();
  });

  test('a credit can be marked used without an amount, and then counts no spend', async () => {
    const session = await open();
    await type('coffee');
    await tap('Use & Log: $25 credit, resets Apr 1, Dining 1');
    await enter('');
    await tap('Log');
    expect(claims(session)).toMatchObject([{ amountCents: 2_500 }]);
    expect(claims(session)[0]).not.toHaveProperty('spend');
    expect(yearSpend(session, 'dining')).toBe(0);
  });

  test('redeeming an offer updates the offer and counts the spend, and Undo restores both', async () => {
    const session = await open();
    await type('example outfitters');
    await tap(/^Use & Log: \$20 back/);
    expect(amount().value).toBe('100');
    await tap('Log');

    expect(offerState(session)).toBe('redeemed');
    expect(read(session.repository.offers)[0]?.redeemedOn).toBe('2030-03-15');
    expect(yearSpend(session, 'travel')).toBe(10_000);
    expect(screen.queryByText(/^\$20 back/)).toBeNull();

    await tap('Undo');
    expect(await screen.findByText(/^\$20 back/)).toBeDefined();
    expect(offerState(session)).toBe('added');
    expect(read(session.repository.offers)[0]).not.toHaveProperty('redeemedOn');
    expect(yearSpend(session, 'travel')).toBe(0);
  });

  test("a purchase below an offer's minimum leaves it open", async () => {
    const session = await open();
    await type('example outfitters');
    await tap(/^Use & Log: \$20 back/);
    await enter('30');
    expect(screen.getByText(/leaves the offer open/)).toBeDefined();
    await tap('Log');
    expect(offerState(session)).toBe('added');
    expect(yearSpend(session, 'travel')).toBe(3_000);
  });

  test('spend alone can be logged when no credit applies, and needs an amount', async () => {
    const session = await open();
    await type('xylophone');
    await tap('Log spend: 1x PTS on everything else, Dining 1');
    await tap('Log');
    expect(screen.getByText('Enter the amount in dollars.')).toBeDefined();
    expect(document.activeElement).toBe(amount());
    await enter('12');
    await tap('Log');

    expect(screen.getByText('Logged $12 spend · Dining 1')).toBeDefined();
    expect(yearSpend(session, 'dining')).toBe(1_200);
    expect(claims(session)).toEqual([]);

    await tap('Undo');
    expect(yearSpend(session, 'dining')).toBe(0);
  });

  test('a benefit without a dollar value is marked used, with its spend', async () => {
    const session = await open();
    await type('imaginary lounge');
    await tap('Use & Log: Lounge visit, resets Jan 1, 2031, Cash 1');
    expect(screen.getByText('Marks Lounge visit as used.')).toBeDefined();
    await enter('20');
    expect(screen.getByText('Marks Lounge visit as used and counts $20 as spend.')).toBeDefined();
    await tap('Log');
    expect(claims(session)).toMatchObject([{ amountCents: 0, spend: { cents: 2_000 } }]);
    expect(yearSpend(session, 'cash')).toBe(2_000);
  });

  test('Cancel closes the form and goes back to its button', async () => {
    await open();
    await type('coffee');
    await tap('Use & Log: $25 credit, resets Apr 1, Dining 1');
    await tap('Cancel');
    expect(screen.queryByRole('textbox', { name: 'Purchase amount' })).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Use & Log: $25 credit, resets Apr 1, Dining 1',
    );
  });
});

describe('a new day', () => {
  test('an open form and what is typed in it stay, and log into the new period', async () => {
    const session = await open();
    await type('coffee');
    await tap('Use & Log: $25 credit, resets Apr 1, Dining 1');
    await enter('10');
    await act(async () => {
      vi.setSystemTime(new Date('2030-04-01T12:00:00Z'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(amount().value).toBe('10');
    await tap('Log');
    expect(claims(session)).toMatchObject([{ periodKey: '2030-04', amountCents: 1_000 }]);
  });
});

describe('rate switches', () => {
  test('a quarter is switched on and then marked as capped, each with one tap', async () => {
    const session = await open();
    await tap('Groceries');
    expect(screen.queryByText('5x MLS on groceries')).toBeNull();
    await tap('Rotating 1: 5x MLS switched on');
    expect(screen.getByText('5x MLS on groceries')).toBeDefined();
    expect(cardIn(session, 'rotator')?.activatedQuarters).toEqual({ '2030-Q1': true });

    await tap('Rotating 1: 5x MLS cap reached');
    expect(screen.queryByText('5x MLS on groceries')).toBeNull();
    expect(cardIn(session, 'rotator')?.capReached).toEqual({ quarterly: { '2030-Q1': true } });
    // The chip stays pressed, and tapping it again takes the mark back.
    await tap('Rotating 1: 5x MLS cap reached');
    expect(screen.getByText('5x MLS on groceries')).toBeDefined();
  });

  test('marking has its own Undo, and the issuer’s page is a link', async () => {
    const session = await open();
    await tap('Groceries');
    const link = screen.getByRole('link', { name: 'Switch it on with the issuer' });
    expect(link.getAttribute('href')).toBe('https://bank.example.com/activate');
    await tap('Rotating 1: 5x MLS switched on');
    await tap('Undo');
    expect(cardIn(session, 'rotator')?.activatedQuarters).toEqual({ '2030-Q1': false });
  });
});

describe('saved phrases', () => {
  test('one is shown as interpreted, and Change replaces it', async () => {
    const session = await open();
    await type('Corner Bakery');
    expect(screen.getByRole('status').textContent).toBe('Interpreted as: Dining (AI guess)');
    await tap('Change');
    const choices = screen.getByRole('group', { name: 'Which category is it?' });
    await act(async () => {
      fireEvent.click(within(choices).getByRole('button', { name: 'Groceries' }));
    });
    expect(screen.getByRole('status').textContent).toBe('Interpreted as: Groceries');
    expect(read(session.repository.aliases)).toEqual([
      {
        id: 'corner bakery',
        categoryIds: ['groceries'],
        source: 'member',
        lastUsedOn: '2030-03-15',
      },
    ]);
  });

  test('looking one up notes the day it was used', async () => {
    const session = await open();
    await type('corner bakery');
    expect(read(session.repository.aliases)[0]?.lastUsedOn).toBe('2030-03-15');
  });

  test('so can a merchant that has none, and a perk needs none', async () => {
    await open();
    await type('uber eats');
    expect(screen.getByRole('status').textContent).toBe('For: Uber Eats');
    expect(screen.getByRole('button', { name: 'Set the category' })).toBeDefined();
    await type('lounge');
    expect(screen.getByRole('status').textContent).toBe('For any purchase');
    expect(screen.queryByRole('button', { name: 'Set the category' })).toBeNull();
  });

  test('a phrase nobody knows can be given a category', async () => {
    const session = await open();
    await type('xylophone shop');
    await tap('Set the category');
    const choices = screen.getByRole('group', { name: 'Which category is it?' });
    await act(async () => {
      fireEvent.click(within(choices).getByRole('button', { name: 'Movies' }));
    });
    expect(screen.getByRole('status').textContent).toBe('Interpreted as: Movies');
    expect(read(session.repository.aliases).map((a) => a.id)).toContain('xylophone shop');
  });
});

function renderWith(interpreters: readonly Interpreter[]) {
  const session = testSession(household());
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: () => Promise.resolve() }}>
        <WhichCard interpreters={interpreters} />
      </SessionProvider>
    </ToastProvider>,
  );
  return session;
}

const interpreter = (interpret: Interpreter['interpret']): Interpreter => ({
  id: 'sample',
  order: 10,
  interpret,
});

const answering = (answer: Interpretation) => interpreter(vi.fn(() => Promise.resolve(answer)));

describe('the seam for an online interpretation', () => {
  test('the local answer shows at once and stays usable while it is waited for', async () => {
    const interpret = vi.fn(() => new Promise<never>(() => undefined));
    renderWith([interpreter(interpret)]);
    await type('xylophone shop');
    expect(screen.getAllByText('1x PTS on everything else').length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(interpret).toHaveBeenCalled());
    await tap('Dining');
    expect(screen.getByText('3x PTS on dining')).toBeDefined();
  });

  test('a likely answer is shown and saved for next time', async () => {
    const session = renderWith([answering({ categoryIds: ['movies'], probability: 0.9 })]);
    await type('xylophone shop');
    expect(await screen.findByText('Interpreted as: Movies (AI guess)')).toBeDefined();
    expect(read(session.repository.aliases)).toContainEqual({
      id: 'xylophone shop',
      categoryIds: ['movies'],
      source: 'ai',
      lastUsedOn: '2030-03-15',
    });
  });

  test('an unsure answer is shown and not saved', async () => {
    const session = renderWith([answering({ categoryIds: ['movies'], probability: 0.5 })]);
    await type('xylophone shop');
    expect(await screen.findByText('Interpreted as: Movies (AI guess)')).toBeDefined();
    expect(read(session.repository.aliases)).toHaveLength(1);
  });

  test('one that fails or has no answer leaves the next one to answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = interpreter(() => Promise.reject(new Error('made up')));
    const silent = interpreter(() => Promise.resolve(null));
    renderWith([broken, silent, answering({ categoryIds: ['movies'], probability: 0.9 })]);
    await type('xylophone shop');
    expect(await screen.findByText('Interpreted as: Movies (AI guess)')).toBeDefined();
  });

  test('a phrase the app knows is sent nowhere', async () => {
    const interpret = vi.fn(() => Promise.resolve(null));
    renderWith([interpreter(interpret)]);
    await type('coffee');
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(interpret).not.toHaveBeenCalled();
  });
});

test('axe finds nothing, with an answer, an open form and the switches on screen', async () => {
  await open();
  await type('$30 grocery');
  await tap(/^Log spend: 2% back/);
  const result = await axe.run(document.body, {
    // jsdom lays nothing out, so contrast is checked by the theme tests.
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(result.violations).toEqual([]);
});
