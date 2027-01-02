import { act, fireEvent, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import section from '../../../src/settings/sections/members/index.tsx';
import { referencesTo } from '../../../src/settings/sections/members/references.ts';
import { openApp, testSession } from '../../app/session.tsx';
import { fixtureHousehold, JAMIE, ROBIN } from '../../data/fixture.ts';
import { expectNoAxeViolations, sheet } from '../../mounts/capture_inbox/inbox.tsx';
import { IN_TOAST } from '../../ui/in-toast.ts';
import { household, show, tap, type } from '../household/show.tsx';

const names = () =>
  screen.getAllByRole<HTMLInputElement>('textbox', { name: /^(You|Person)/ }).map((i) => i.value);

test('says that the list gives nobody access', async () => {
  await show(section);
  expect(screen.getByText(/This list alone gives nobody access/)).toBeDefined();
  expect(names()).toEqual(['Robin', 'Jamie']);
});

test('renaming writes the name alone', async () => {
  const { session } = await show(section);
  const patch = vi.spyOn(session.repository.members, 'patch');
  expect(screen.queryByRole('button', { name: 'Save name' })).toBeNull();
  type('Person 2', 'Jay');
  await tap('Save name');
  expect(patch).toHaveBeenCalledExactlyOnceWith(JAMIE, { name: 'Jay' });
  expect(names()).toEqual(['Robin', 'Jay']);
});

test('moving changes the order and keeps the focus on the person', async () => {
  const { session } = await show(section);
  await tap('Move Jamie up');
  expect(names()).toEqual(['Jamie', 'Robin']);
  // At the top, "up" is gone, so the focus is on "down".
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Jamie down' }));
  expect((await household(session)).members.map((m) => [m.id, m.order])).toEqual([
    [ROBIN, 1],
    [JAMIE, 0],
  ]);
});

test('someone who is named anywhere cannot be removed, and you are never offered', async () => {
  const { session } = await show(section);
  expect(screen.queryByRole('button', { name: 'Remove Robin' })).toBeNull();
  await tap('Remove Jamie');
  expect(
    screen.getByText(/Jamie can’t be removed.*1 card.*1 log entry.*1 restaurant/),
  ).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  await tap('OK');
  expect((await household(session)).members).toHaveLength(2);
});

test('a person added by mistake can be removed again', async () => {
  const { session } = await show(section);
  await tap('Add person');
  expect(screen.getByText('Enter a first name.')).toBeDefined();
  type('New person’s first name', ' Sam ');
  await act(async () => {
    fireEvent.submit(screen.getByRole('form', { name: 'Add a person' }));
  });
  expect(names()).toEqual(['Robin', 'Jamie', 'Sam']);

  await tap('Remove Sam');
  await tap('Remove');
  expect((await household(session)).members).toHaveLength(2);
});

test('every kind of reference counts', () => {
  expect(referencesTo(fixtureHousehold(), JAMIE)).toEqual([
    '1 card',
    '1 log entry',
    '1 restaurant',
    '1 set of personal settings',
  ]);
  expect(referencesTo(fixtureHousehold(), 'nobody')).toEqual([]);
});

test('the question mark shows how to let someone sign in, with the IDs it takes', async () => {
  const session = testSession();
  openApp('/settings/household', session);
  await screen.findByRole('heading', { level: 2, name: 'People' });
  type('New person’s first name', 'Sam');
  await tap('Add person');
  await tap('Help: People');

  const added = (await household(session)).members.find((m) => m.name === 'Sam');
  const id = (name: string) => sheet().getByRole<HTMLInputElement>('textbox', { name }).value;
  expect(id('householdId')).toBe(session.repository.householdId);
  expect(id('memberId for Jamie')).toBe(JAMIE);
  expect(id('memberId for Sam')).toBe(added?.id);
  // Your own is in use already.
  expect(sheet().queryByRole('textbox', { name: 'memberId for Robin' })).toBeNull();
  expect(sheet().queryByText(/This is the demo/)).toBeNull();
  await expectNoAxeViolations();

  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', Object.assign(navigator, { clipboard: { writeText } }));
  await tap('Copy ID for Sam');
  expect(writeText).toHaveBeenCalledWith(added?.id);
  expect(screen.getByText('Copied the ID for Sam.', IN_TOAST)).toBeDefined();
});

test('the demo says that its IDs are made up', async () => {
  openApp('/settings/household', testSession(undefined, { kind: 'demo' }));
  await screen.findByRole('heading', { level: 2, name: 'People' });
  await tap('Help: People');
  expect(sheet().getByText(/This is the demo/)).toBeDefined();
});

test('someone alone is told where an ID will show', async () => {
  const data = fixtureHousehold();
  openApp(
    '/settings/household',
    testSession({ ...data, members: data.members.filter((m) => m.id === ROBIN) }),
  );
  await screen.findByRole('heading', { level: 2, name: 'People' });
  await tap('Help: People');
  expect(sheet().getByText(/Nobody else is on the list yet/)).toBeDefined();
});

test('two people with one name are told apart by their number on the page', async () => {
  const data = fixtureHousehold();
  const twin = { id: 'twin', name: 'Jamie', order: 9 };
  openApp('/settings/household', testSession({ ...data, members: [...data.members, twin] }));
  await screen.findByRole('heading', { level: 2, name: 'People' });
  await tap('Help: People');
  const id = (name: string) => sheet().getByRole<HTMLInputElement>('textbox', { name }).value;
  expect(id('memberId for Jamie (person 2)')).toBe(JAMIE);
  expect(id('memberId for Jamie (person 3)')).toBe('twin');
});
