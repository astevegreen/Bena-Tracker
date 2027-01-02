import '../../ui/helpers.ts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type {
  CardTemplate,
  Catalog,
  DiningSpot,
  HouseholdData,
} from '../../../src/shared/domain/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/dining_directory/index.tsx';
import { freezeToday, testCatalog, testSession, type TestSession } from '../../app/session.tsx';
import { emptyHousehold, fixtureHousehold, ROBIN, TODAY } from '../../data/fixture.ts';
import { IN_TOAST } from '../../ui/in-toast.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

function show(session: TestSession, catalog: Catalog = testCatalog) {
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
}

async function open(
  data: HouseholdData = fixtureHousehold(),
  session = testSession(data),
  catalog = testCatalog,
) {
  show(session, catalog);
  await screen.findByRole('button', { name: 'Add spot' });
  return session;
}

const saved = ({ repository }: TestSession) =>
  new Promise<readonly DiningSpot[]>((resolve) => void repository.diningSpots.watch(resolve));

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const cityField = () => screen.getByLabelText<HTMLInputElement>('City');
const linkNames = () => screen.getAllByRole('link').map((link) => link.textContent);
const mapsLink = () => screen.getByRole('link', { name: /Google Maps/ });

async function expectAccessible() {
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map(({ id }) => id)).toEqual([]);
}

test('the city starts as the home area, and the links open elsewhere', async () => {
  await open();
  expect(cityField().value).toBe('Springfield');
  expect(mapsLink().getAttribute('href')).toContain('restaurants%20in%20Springfield');
  for (const link of screen.getAllByRole('link')) {
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');
  }
  type('City', 'Chicago');
  expect(mapsLink().getAttribute('href')).toContain('Chicago');
  const metro = screen.getByRole('link', { name: /Exclusive Tables.*, in Chicago/ });
  expect(metro.getAttribute('href')).toContain('?metroId=3');
  await expectAccessible();
});

test('with no cards and no home area the tab still works', async () => {
  await open(emptyHousehold());
  expect(cityField().value).toBe('');
  expect(linkNames()).toEqual([
    'Resy Credit eligible restaurants',
    'OpenTable Exclusive Tables for the Chase dining credit',
    'Search Google Maps for restaurants',
  ]);
  expect(screen.queryByText(/has a dining credit/)).toBeNull();
  expect(screen.getByText('No spots yet')).toBeDefined();
});

test('a programme with a credit on an open card comes first', async () => {
  const template = testCatalog.cards['example/everyday'] as CardTemplate;
  const catalog: Catalog = {
    ...testCatalog,
    cards: {
      ...testCatalog.cards,
      'example/everyday': {
        ...template,
        benefits: template.benefits.map((benefit) => ({
          ...benefit,
          merchants: ['OpenTable Exclusive Tables'],
        })),
      },
    },
  };
  await open(fixtureHousehold(), testSession(), catalog);
  expect(linkNames()[0]).toBe('OpenTable Exclusive Tables for the Chase dining credit');
  expect(screen.getByText('A card here has a dining credit for OpenTable')).toBeDefined();
});

test('adding focuses the first missing field, then saves as confirmed today', async () => {
  const session = await open({ ...fixtureHousehold(), cards: [], diningSpots: [] });
  type('City', 'Shelbyville');
  await tap('Add spot');
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText<HTMLInputElement>('City').value).toBe('Shelbyville');
  await tap('Save');
  expect(document.activeElement).toBe(dialog.getByLabelText('Restaurant'));
  expect(dialog.getByText('Choose a program.')).toBeDefined();

  type('Restaurant', 'Example Table');
  type('Program', 'opentable');
  type(/Link/, 'javascript:alert(1)');
  await tap('Save');
  expect(document.activeElement).toBe(dialog.getByLabelText(/Link/));
  await expectAccessible();
  type(/Link/, '');
  await tap('Save');

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('Last confirmed Mar 15, 2030')).toBeDefined();
  expect(screen.getByText('Added by Robin')).toBeDefined();
  const [spot] = await saved(session);
  expect(spot).toMatchObject({
    name: 'Example Table',
    city: 'Shelbyville',
    program: 'opentable',
    verifiedOn: TODAY,
  });
  expect(spot?.addedBy).toBe(session.repository.memberId);
  expect(spot).not.toHaveProperty('url');
});

test('editing sends only what changed and clears an emptied field', async () => {
  const session = await open();
  const patch = vi.spyOn(session.repository.diningSpots, 'patch');
  await tap('Edit Example Bistro, Springfield');
  type(/Link/, '');
  type(/Notes/, 'Patio');
  await tap('Save');
  expect(patch).toHaveBeenCalledWith('spot-1', { url: null, notes: 'Patio' });
  expect(screen.queryByRole('link', { name: /Open the link/ })).toBeNull();
});

test('confirming is one tap, and Undo takes it back', async () => {
  const session = await open();
  expect(screen.getByText('Not confirmed yet')).toBeDefined();
  expect(screen.getByText('Added by Jamie')).toBeDefined();
  await tap('Confirm today: Example Bistro, Springfield');
  expect((await saved(session))[0]?.verifiedOn).toBe(TODAY);
  expect(screen.queryByRole('button', { name: /^Confirm today:/ })).toBeNull();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Edit Example Bistro, Springfield' }),
    ),
  );
  await tap('Undo');
  expect((await saved(session))[0]).not.toHaveProperty('verifiedOn');
  expect(screen.getByText('Not confirmed yet')).toBeDefined();
  expect(screen.getByText('Added by Jamie')).toBeDefined();
});

test('Undo brings back the day it was confirmed before', async () => {
  const data = fixtureHousehold();
  data.diningSpots = data.diningSpots.map((spot) => ({ ...spot, verifiedOn: '2030-01-05' }));
  const session = await open(data);
  await tap('Confirm today: Example Bistro, Springfield');
  await tap('Undo');
  expect((await saved(session))[0]?.verifiedOn).toBe('2030-01-05');
});

test('deleting asks first', async () => {
  const session = await open();
  await tap('Edit Example Bistro, Springfield');
  await tap('Delete');
  expect(within(screen.getByRole('dialog')).getByText(/can’t be undone/)).toBeDefined();
  await tap('Keep it');
  expect(await saved(session)).toHaveLength(1);

  await tap('Edit Example Bistro, Springfield');
  await tap('Delete');
  await tap('Delete spot');
  expect(await saved(session)).toHaveLength(0);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add spot' })),
  );
});

test('searching filters as you type and says when nothing matches', async () => {
  await open();
  type('Search your spots', 'BISTRO');
  expect(screen.getByRole('heading', { name: 'Example Bistro' })).toBeDefined();
  type('Search your spots', 'pizza');
  expect(screen.getByText('No spots match that search')).toBeDefined();
  expect(screen.getByRole('status').textContent).toBe('0 of 1 spots shown');
});

test('a city without a saved spot says so, and the rest stand under other cities', async () => {
  await open();
  expect(screen.getByRole('list', { name: 'Your spots' })).toBeDefined();
  expect(screen.queryByText(/No saved spots/)).toBeNull();

  type('City', ' Chicago ');
  expect(screen.getByText('No saved spots in Chicago')).toBeDefined();
  const others = screen.getByRole('list', { name: 'Other cities' });
  expect(within(others).getByRole('heading', { name: 'Example Bistro' })).toBeDefined();
  await expectAccessible();

  // A search that finds nothing has nothing to put under other cities.
  type('Search your spots', 'pizza');
  expect(screen.getByText('No saved spots in Chicago')).toBeDefined();
  expect(screen.queryByText('Other cities')).toBeNull();

  // A search doesn't turn a city that has a spot into one without.
  type('City', 'springfield, IL');
  expect(screen.queryByText(/No saved spots/)).toBeNull();
  type('City', '');
  expect(screen.queryByText(/No saved spots/)).toBeNull();
});

test('an unsafe stored link is never a link', async () => {
  const data = fixtureHousehold();
  data.diningSpots = data.diningSpots.map((spot) => ({ ...spot, url: 'javascript:alert(1)' }));
  await open(data);
  expect(screen.queryByRole('link', { name: /Open the link/ })).toBeNull();
  expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  await tap('Edit Example Bistro, Springfield');
  await tap('Save');
  expect(screen.getByText(/starts with https/)).toBeDefined();
  await expectAccessible();
});

test('a write the store refuses is reported', async () => {
  const session = testSession();
  vi.spyOn(session.repository.diningSpots, 'patch').mockRejectedValue(new Error('Refused'));
  await open(fixtureHousehold(), session);
  await tap('Confirm today: Example Bistro, Springfield');
  expect(screen.getByText('That could not be saved.', IN_TOAST)).toBeDefined();
  expect(session.repository.memberId).toBe(ROBIN);
});

test('while the household loads, the spots show a placeholder', () => {
  const session = testSession();
  vi.spyOn(session.repository.diningSpots, 'watch').mockImplementation(() => () => undefined);
  show(session);
  expect(screen.getAllByText('Loading').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Add spot' })).toBeNull();
});

test('spots that cannot be read say so, and the official lists stay', async () => {
  const session = testSession();
  vi.spyOn(session.repository.diningSpots, 'watch').mockImplementation((_value, onError) => {
    onError?.(new Error('Unreadable'));
    return () => undefined;
  });
  show(session);
  expect(await screen.findByText('The spots can’t be read')).toBeDefined();
  expect(await screen.findByRole('link', { name: /Google Maps/ })).toBeDefined();
});
