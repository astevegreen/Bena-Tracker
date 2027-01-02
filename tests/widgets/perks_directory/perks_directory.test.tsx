import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { CardTemplate, Enrollment, HouseholdData } from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/perks_directory/index.tsx';
import { freezeToday, testSession, type TestSession } from '../../app/session.tsx';
import { emptyHousehold } from '../../data/fixture.ts';
import { card, catalog, household, ROBIN } from './fixture.ts';
import { IN_TOAST } from '../../ui/in-toast.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function show(session: TestSession, known = catalog) {
  return render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog: known, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
}

async function open(data: HouseholdData = household(), session = testSession(data)) {
  show(session);
  await screen.findByRole('searchbox', { name: 'Search perks' });
  return session;
}

const saved = ({ repository }: TestSession) =>
  new Promise<readonly Enrollment[]>((resolve) => void repository.enrollments.watch(resolve));

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const clean = async () => {
  const result = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(result.violations).toEqual([]);
};

test('search and filter narrow the perks', async () => {
  await open();
  expect(screen.getByText('Lounges (1)')).toBeDefined();
  expect(screen.getByText('Dining (1)')).toBeDefined();
  expect(screen.getByText(/covers Robin, Jamie/)).toBeDefined();

  type('Search perks', 'early');
  expect(screen.queryByText('Lounges (1)')).toBeNull();
  expect(screen.getByText('Dining (1)').closest('details')?.open).toBe(true);

  type('Search perks', '');
  await tap('Lounges');
  expect(screen.queryByText('Dining (1)')).toBeNull();
  expect(screen.queryByText(/Credits that need/)).toBeNull();

  type('Search perks', 'zebra');
  expect(screen.getByText('No perks match')).toBeDefined();
});

test('marking enrolled is one tap, never a second record, and can be undone', async () => {
  const session = await open();
  const mark = 'Mark Jamie enrolled in Lounge pass on Card A';
  await tap(mark);
  expect(await saved(session)).toMatchObject([
    { memberId: 'jamie', kind: 'perk', targetId: 'lounge-pass', cardInstanceId: 'card-a' },
  ]);
  await tap('Mark Jamie not enrolled in Lounge pass on Card A');
  await tap(mark);
  expect(await saved(session)).toHaveLength(1);
});

test('Undo takes back a new record', async () => {
  const session = await open();
  await tap('Mark Robin enrolled in Streaming credit on Card A');
  await tap('Undo');
  expect(await saved(session)).toEqual([]);
});

test('Undo puts an earlier state back', async () => {
  const data = household();
  data.enrollments = [
    {
      id: 'r1',
      memberId: ROBIN,
      cardInstanceId: 'card-a',
      kind: 'loyalty',
      targetId: 'pretend-hotels',
      state: 'needs_enrollment',
    },
  ];
  const session = await open(data);
  await tap('Loyalty');
  await tap('Mark Robin enrolled in Pretend Hotels');
  expect((await saved(session))[0]?.state).toBe('enrolled');
  await tap('Undo');
  expect(await saved(session)).toEqual(data.enrollments);
});

test('a tier, expiry and notes can be edited and cleared', async () => {
  const session = await open();
  await tap('Loyalty');
  await tap('Edit Pretend Hotels for Robin');
  type('Enrollment', 'enrolled');
  type(/Current tier/, 'Diamond');
  type(/Status expires/, '2031-01-31');
  await tap('Save');
  expect(screen.getByText('Diamond')).toBeDefined();
  expect(screen.getByText('Expires Jan 31, 2031')).toBeDefined();

  await tap('Edit Pretend Hotels for Robin');
  type(/Current tier/, '');
  type(/Notes/, 'Renews with nights');
  await tap('Save');
  const [record, ...rest] = await saved(session);
  expect(rest).toEqual([]);
  expect(record).not.toHaveProperty('tier');
  expect(record).toMatchObject({ notes: 'Renews with nights', expiresOn: '2031-01-31' });
});

test('a programme joined without a card can be added and removed', async () => {
  const session = await open();
  await tap('Loyalty');
  await tap('Add a program for Robin');
  await tap('Save');
  expect(screen.getByText('Pick a program.')).toBeDefined();
  expect(document.activeElement).toBe(screen.getByLabelText('Program'));
  expect(screen.queryByRole('option', { name: 'Pretend Hotels' })).toBeNull();
  type('Program', 'sample-air');
  await tap('Save');
  const [record] = await saved(session);
  expect(record).toMatchObject({ targetId: 'sample-air', state: 'enrolled' });
  expect(record).not.toHaveProperty('cardInstanceId');

  await tap('Edit Sample Air for Robin');
  await tap('Remove');
  expect(await saved(session)).toEqual([]);
  await tap('Undo');
  expect(await saved(session)).toHaveLength(1);
});

/** What the picker of Coverage Check says is looked at. */
const lookedAt = () => screen.getByText(/^Cards:/).textContent;
const covers = () => screen.queryAllByRole('heading', { level: 4 }).map((h) => h.textContent);

test('Coverage Check lists every open card’s terms, narrows by words and follows a named card', async () => {
  await open();
  await tap('Coverage Check');
  expect(lookedAt()).toBe('Cards: All open cards');
  expect(screen.getByText(/Delays over 6 hours/)).toBeDefined();
  expect(screen.getByText(/phone bill is paid/)).toBeDefined();
  expect(screen.getByText('Limit: $500')).toBeDefined();
  expect(screen.getByText(/Secondary: pays after/)).toBeDefined();
  expect(
    screen.getByRole('link', { name: 'Issuer’s page on trip delay for Card A' }),
  ).toMatchObject({ rel: 'noreferrer', target: '_blank' });

  type(/What happened/, 'cracked screen');
  expect(screen.queryByText(/Delays over 6 hours/)).toBeNull();
  expect(screen.getByText(/phone bill is paid/)).toBeDefined();

  type(/What happened/, 'zebra');
  expect(screen.getByText('No rule matched these words')).toBeDefined();
  expect(screen.getByText(/guide to benefits decides/)).toBeDefined();

  type(/What happened/, 'card b flight delayed');
  expect(lookedAt()).toBe('Cards: Card B');
  expect(screen.getByText('No protections listed')).toBeDefined();
  await tap('All open cards');
  expect(screen.getByText(/Delays over 6 hours/)).toBeDefined();
});

/** A third card with its own terms for a delay, and a fourth of the same product as the first. */
async function openFour() {
  const data = household();
  data.cards.push(
    card('card-c', { templateId: 'example/trips', label: 'Card C' }),
    card('card-d', { label: 'Card D' }),
  );
  const trips = {
    ...(catalog.cards['example/daily'] as CardTemplate),
    id: 'example/trips',
    name: 'Trips',
    protections: [
      { ruleId: 'trip-delay', terms: 'Delays over 12 hours.', limitCents: 30_000, primary: true },
    ],
  };
  show(testSession(data), { ...catalog, cards: { ...catalog.cards, [trips.id]: trips } });
  await screen.findByRole('searchbox', { name: 'Search perks' });
  await tap('Coverage Check');
}

test('each cover is listed once, with every card’s own terms under it', async () => {
  await openFour();
  expect(covers()).toEqual(['Cell phone protection', 'Trip delay']);
  type(/What happened/, 'flight delayed');
  expect(covers()).toEqual(['Trip delay']);
  const own = within(screen.getByRole('list', { name: 'Trip delay by card' }));
  // The two cards of one product say the same, so they share an entry.
  expect(own.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    expect.stringMatching(
      /^Card A · Summit Reserve; Card D · Summit ReserveDelays over 6 hours.*Limit: \$500Secondary/,
    ),
    expect.stringMatching(/^Card C · TripsDelays over 12 hours\.Limit: \$300Primary/),
  ]);
  await clean();
});

test('one or more cards can be picked, and none picked is all of them again', async () => {
  await openFour();
  await tap('Card C · Trips');
  expect(lookedAt()).toBe('Cards: Card C');
  expect(covers()).toEqual(['Trip delay']);
  expect(screen.queryByText(/Delays over 6 hours/)).toBeNull();
  await tap('Card A · Summit Reserve');
  expect(lookedAt()).toBe('Cards: Card A, Card C');
  expect(screen.getByText(/Delays over 6 hours/)).toBeDefined();
  expect(screen.getByText('2 protections listed for Card A, Card C')).toBeDefined();

  await tap('Card A · Summit Reserve');
  await tap('Card C · Trips');
  expect(lookedAt()).toBe('Cards: All open cards');
  expect(screen.getByRole('button', { name: 'All open cards' })).toMatchObject({
    ariaPressed: 'true',
  });
  expect(screen.getByText('2 protections listed for all open cards')).toBeDefined();
});

test('naming a product that two open cards are shows both', async () => {
  await openFour();
  type(/What happened/, 'summit reserve flight delayed');
  expect(lookedAt()).toBe('Cards: Card A, Card D');
  const own = within(screen.getByRole('list', { name: 'Trip delay by card' }));
  expect(own.getByText('Card A · Summit Reserve; Card D · Summit Reserve')).toBeDefined();
  expect(screen.queryByText(/Delays over 12 hours/)).toBeNull();
});

test('with one open card there is nothing to pick', async () => {
  const data = household();
  await open({ ...data, cards: data.cards.slice(0, 1) });
  await tap('Coverage Check');
  expect(screen.queryByText(/^Cards:/)).toBeNull();
  expect(screen.getByText(/Delays over 6 hours/)).toBeDefined();
});

test('the three parts pass axe, and so does the sheet', async () => {
  await open();
  await clean();
  await tap('Loyalty');
  await clean();
  await tap('Edit Pretend Hotels for Robin');
  await clean();
  await tap('Close');
  await tap('Coverage Check');
  await clean();
});

test('with no cards there is nothing to list, and a programme can still be added', async () => {
  show(testSession(emptyHousehold()));
  await screen.findAllByText('No open cards');
  expect(screen.getAllByText('No open cards')).toHaveLength(2);
  await tap('Loyalty');
  const person = screen.getByRole('region', { name: 'Loyalty status of Jamie' });
  expect(within(person).getByRole('button', { name: 'Add a program for Jamie' })).toBeDefined();
});

test('it says when it is loading, and when a read fails', async () => {
  const waiting = testSession(household());
  vi.spyOn(waiting.repository.enrollments, 'watch').mockImplementation(() => () => undefined);
  const first = show(waiting);
  expect(screen.getByText('Loading')).toBeDefined();
  first.unmount();

  const failing = testSession(household());
  vi.spyOn(failing.repository.cards, 'watch').mockImplementation((_, onError) => {
    onError?.(new Error('Refused'));
    return () => undefined;
  });
  show(failing);
  expect(await screen.findByText('The perks can’t be read')).toBeDefined();
});

test('a write the store refuses is reported', async () => {
  const session = testSession(household());
  vi.spyOn(session.repository.enrollments, 'put').mockImplementation(() =>
    Promise.reject(new Error('Refused')),
  );
  await open(household(), session);
  await tap('Mark Robin enrolled in Streaming credit on Card A');
  expect(screen.getByText('That could not be saved.', IN_TOAST)).toBeDefined();
});

test('it says how to enroll and how to claim, and names a card’s own perk', async () => {
  await open();
  expect(screen.getByText(/Ask for the pass in your account/)).toBeDefined();
  expect(screen.getByRole('link', { name: 'How to enroll in Lounge pass' })).toMatchObject({
    href: 'https://bank.example.com/lounge',
    rel: 'noreferrer',
  });
  expect(screen.getByText(/Daily: Lounge pass for a year/)).toBeDefined();
  await tap('Loyalty');
  expect(screen.getByText('Link your account.')).toBeDefined();
  await tap('Coverage Check');
  expect(screen.getByText('To claim: Call the number on the card.')).toBeDefined();
});

test('editing an unrecorded programme records nothing until it says whether they are in', async () => {
  const session = await open();
  await tap('Loyalty');
  await tap('Edit Pretend Hotels for Robin');
  await tap('Save');
  expect(await saved(session)).toEqual([]);

  await tap('Edit Pretend Hotels for Robin');
  type(/Notes/, 'Ask at the desk');
  await tap('Save');
  expect(screen.getByText('Pick whether they are enrolled.')).toBeDefined();
  expect(document.activeElement).toBe(screen.getByLabelText('Enrollment'));
  expect(await saved(session)).toEqual([]);
  type('Enrollment', 'needs_enrollment');
  await tap('Save');
  expect(await saved(session)).toMatchObject([
    { state: 'needs_enrollment', notes: 'Ask at the desk' },
  ]);
});

test('a programme recorded while the add sheet is open is changed, not added twice', async () => {
  const session = await open();
  await tap('Loyalty');
  await tap('Add a program for Robin');
  type('Program', 'sample-air');
  await act(() =>
    session.repository.enrollments.put({
      id: 'elsewhere',
      memberId: ROBIN,
      kind: 'loyalty',
      targetId: 'sample-air',
      state: 'needs_enrollment',
    }),
  );
  await tap('Save');
  expect(await saved(session)).toMatchObject([{ id: 'elsewhere', state: 'enrolled' }]);
});
