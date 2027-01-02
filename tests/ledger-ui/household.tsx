// A made-up card with a credit in every state, and the ways the tests of the credit screens act on it.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { DemoRepository } from '../../src/data/demo/repository.ts';
import { SessionProvider } from '../../src/data/session-context.tsx';
import type {
  BenefitDefinition,
  Catalog,
  ClaimEvent,
  HouseholdData,
  LedgerEvent,
} from '../../src/shared/domain/index.ts';
import { ToastProvider } from '../../src/ui/index.ts';
import { freezeToday, testCatalog, testSession } from '../app/session.tsx';
import { CARD, claim, fixtureHousehold, JAMIE, ROBIN } from '../data/fixture.ts';

/** The day is 2030-03-15, and the card's year starts on January 10. */
export function freezeEachTest() {
  beforeEach(() => {
    freezeToday();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
}

const benefit = (
  id: string,
  name: string,
  over: Partial<BenefitDefinition> & Pick<BenefitDefinition, 'frequency' | 'valueCents'>,
): BenefitDefinition => ({ id, name, category: 'other', ...over });

const BENEFITS: BenefitDefinition[] = [
  // $10 of it is logged.
  benefit('dining-credit', 'Dining credit', { frequency: 'monthly', valueCents: 2_500 }),
  benefit('stream', 'Streaming credit', {
    frequency: 'monthly',
    valueCents: 1_000,
    howTo: 'Pay with the card at a streaming service.',
    enrollment: { required: true, instructions: 'Enroll on the bank’s site first.' },
  }),
  benefit('ride', 'Ride credit', { frequency: 'monthly', valueCents: 1_500 }),
  benefit('office', 'Office credit', { frequency: 'monthly', valueCents: 2_000 }),
  benefit('class', 'Fitness class', { frequency: 'monthly', valueCents: null }),
  benefit('grocery', 'Grocery credit', {
    frequency: 'monthly',
    valueCents: 1_000,
    effectiveFrom: '2030-07-01',
  }),
  benefit('hotel', 'Hotel credit', { frequency: 'quarterly', valueCents: 5_000 }),
  benefit('shop', 'Shop credit', { frequency: 'semi_annual', valueCents: 5_000 }),
  benefit('air', 'Airline credit', { frequency: 'annual', valueCents: 20_000 }),
  // $1,000 of it is spent.
  benefit('companion', 'Companion credit', {
    frequency: 'annual',
    valueCents: 30_000,
    unlock: { spendCents: 2_500_000, period: 'calendar_year' },
  }),
  benefit('resort', 'Resort credit', {
    frequency: 'cardmember_year',
    valueCents: 10_000,
    perCardholder: true,
  }),
  benefit('entry', 'Entry program fee', {
    frequency: 'multi_year',
    everyYears: 4,
    valueCents: 12_000,
  }),
  benefit('gift', 'Welcome gift', { frequency: 'one_time', valueCents: null }),
];

const everyday = testCatalog.cards['example/everyday'];
if (!everyday) throw new Error('The test catalog has no everyday card');

export const catalogOf = (benefits: BenefitDefinition[]): Catalog => ({
  ...testCatalog,
  cards: { ...testCatalog.cards, 'example/everyday': { ...everyday, benefits } },
});
export const catalog = catalogOf(BENEFITS);

export function household(...more: LedgerEvent[]): HouseholdData {
  const data = fixtureHousehold();
  return {
    ...data,
    cards: data.cards.map((card) =>
      card.id === CARD ? { ...card, perCardholderMemberIds: [ROBIN, JAMIE] } : card,
    ),
    ledger: [
      ...data.ledger,
      claim({ eventId: 'ride-claim', benefitId: 'ride', amountCents: 1_500 }),
      claim({
        eventId: 'office-claim',
        benefitId: 'office',
        amountCents: 2_000,
        status: 'pending',
      }),
      claim({
        eventId: 'resort-claim',
        benefitId: 'resort',
        memberId: JAMIE,
        periodKey: 'CY2030',
        amountCents: 10_000,
      }),
      ...more,
    ],
  };
}

interface Options {
  data?: HouseholdData;
  catalog?: Catalog;
  change?: (repository: DemoRepository) => void;
}

export async function show(children: ReactNode, options: Options = {}) {
  const session = testSession(options.data ?? household());
  options.change?.(session.repository);
  await act(async () => {
    render(
      <ToastProvider>
        <SessionProvider
          value={{ session, catalog: options.catalog ?? catalog, signOut: session.signOut }}
        >
          {children}
        </SessionProvider>
      </ToastProvider>,
    );
  });
  return session.repository;
}

/** Every event of a credit, as the store has it now. */
export function eventsOf(repository: DemoRepository, benefitId: string) {
  let events: readonly LedgerEvent[] = [];
  repository.ledger.ofBenefit(CARD, benefitId).watch((value) => {
    events = value;
  })();
  return events;
}
export const claimsOf = (repository: DemoRepository, benefitId: string): ClaimEvent[] => {
  const events = eventsOf(repository, benefitId);
  const voided = new Set(events.map((e) => (e.type === 'void' ? e.voidsEventId : '')));
  return events.filter((e): e is ClaimEvent => e.type === 'claim' && !voided.has(e.eventId));
};

/** The clock moves, and the app looks at it as it does when a phone wakes up. */
export const wakeUpAt = (time: string) =>
  act(async () => {
    vi.setSystemTime(new Date(time));
    document.dispatchEvent(new Event('visibilitychange'));
  });
/** 00:00:30 on April 1 in the household's timezone. */
export const NEW_MONTH = '2030-04-01T04:00:30.000Z';

type Name = string | RegExp;
export const button = (name: Name) => screen.getByRole('button', { name });
export const tap = (name: Name) =>
  act(async () => {
    const target = button(name);
    // As a browser does, before the click.
    target.focus();
    fireEvent.click(target);
  });
export const type = (label: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
export const submit = (name: string) =>
  act(async () => {
    const target = button(name);
    fireEvent.submit(document.getElementById(target.getAttribute('form') ?? '') ?? target);
  });

/** The text of a list's rows, one string a row. */
export const rows = (list: Name) =>
  within(screen.getByRole('list', { name: list }))
    .getAllByRole('listitem')
    .map((row) => row.textContent.replaceAll(/\s+/g, ' ').trim());
export const row = (name: string) => {
  const found = screen.getAllByRole('listitem').find((item) => item.textContent.startsWith(name));
  if (!found) throw new Error(`No row for ${name}`);
  return found;
};

/** jsdom draws nothing, so colour contrast is for the theme tests. */
export async function expectAccessible() {
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join(' ')}`)).toEqual(
    [],
  );
}
