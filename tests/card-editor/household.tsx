// A made-up catalog with every kind of switch a card can have, and the ways the editor's tests act on the screen.
// The household is the fixture's: on 2030-03-15, Robin's `Example 1` is an everyday card and Jamie's `Example 2` a
// travel card.
import '../ui/helpers.ts';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { SessionProvider } from '../../src/data/session-context.tsx';
import type {
  CardInstance,
  CardTemplate,
  Catalog,
  HouseholdData,
} from '../../src/shared/domain/index.ts';
import { ToastProvider } from '../../src/ui/index.ts';
import { freezeToday, testCatalog, testSession, type TestSession } from '../app/session.tsx';
import { CARD, fixtureHousehold } from '../data/fixture.ts';

export function freezeEachTest() {
  beforeEach(() => freezeToday());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
}

const everyday = testCatalog.cards['example/everyday'] as CardTemplate;
const travel = testCatalog.cards['example/travel'] as CardTemplate;

const category = (id: string, name: string, order: number) => ({
  id,
  name,
  order,
  keywords: [],
});

export const catalog: Catalog = {
  ...testCatalog,
  categories: {
    dining: category('dining', 'Dining', 10),
    gas: category('gas', 'Gas', 20),
    groceries: category('groceries', 'Groceries', 30),
    'everything-else': category('everything-else', 'Everything else', 99),
  },
  cards: {
    'example/everyday': {
      ...everyday,
      name: 'Everyday',
      annualFeeCents: 9_500,
      authorizedUserFeeCents: 5_000,
      rotating: {
        id: 'quarterly',
        multiplier: 5,
        currencyId: 'example-points',
        activationRequired: true,
        activationUrl: 'https://bank.example.com/activate',
        cap: { spendCents: 150_000, period: 'quarterly', thenMultiplier: 1 },
        quarters: { '2030-Q1': { categoryIds: ['groceries'], label: 'Groceries' } },
      },
      earningRates: [
        ...everyday.earningRates,
        {
          id: 'dining',
          categoryIds: ['dining'],
          multiplier: 4,
          currencyId: 'example-points',
          cap: { spendCents: 2_500_000, period: 'annual', thenMultiplier: 1 },
        },
        {
          id: 'picked',
          categoryIds: ['dining', 'gas', 'groceries'],
          multiplier: 3,
          currencyId: 'example-points',
          choice: { slots: 1, pickedBy: 'member' },
        },
      ],
    },
    'example/travel': { ...travel, name: 'Travel' },
    'example/premium': {
      ...travel,
      id: 'example/premium',
      name: 'Premium',
      annualFeeCents: 55_000,
    },
    'other/card': { ...travel, id: 'other/card', issuerId: 'other', issuerName: 'Other Bank' },
  },
};

export const household = (change: (data: HouseholdData) => void = () => {}): HouseholdData => {
  const data = fixtureHousehold();
  change(data);
  return data;
};

export function show(children: ReactNode, session: TestSession = testSession(household())) {
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        {children}
      </SessionProvider>
    </ToastProvider>,
  );
  return session;
}

/** The card as the store has it now. */
export function cardOf({ repository }: TestSession, id: string = CARD): CardInstance {
  let found: CardInstance | undefined;
  repository.cards.watch((cards) => {
    found = cards.find((card) => card.id === id);
  })();
  if (!found) throw new Error(`No card ${id}`);
  return found;
}

export function cardsOf({ repository }: TestSession): readonly CardInstance[] {
  let found: readonly CardInstance[] = [];
  repository.cards.watch((cards) => {
    found = cards;
  })();
  return found;
}

type Name = string | RegExp;

export const tap = (name: Name) =>
  act(async () => {
    const target = screen.getByRole('button', { name });
    // As a browser does, before the click.
    target.focus();
    fireEvent.click(target);
  });
export const toggle = (name: Name) =>
  act(async () => {
    fireEvent.click(screen.getByRole('switch', { name }));
  });
export const type = (label: Name, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
/** Taps the button that submits a sheet's form. */
export const submit = (name: string) =>
  act(async () => {
    const target = screen.getByRole('button', { name });
    const form = document.getElementById(target.getAttribute('form') ?? '');
    fireEvent.submit(form ?? target);
  });

export const dialog = (name: Name) => within(screen.getByRole('dialog', { name }));

/** jsdom draws nothing, so colour contrast is for the theme tests. */
export async function expectAccessible() {
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join(' ')}`)).toEqual(
    [],
  );
}
