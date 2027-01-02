import { act, fireEvent, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import section from '../../../src/settings/sections/members/index.tsx';
import { referencesTo } from '../../../src/settings/sections/members/references.ts';
import { fixtureHousehold, JAMIE, ROBIN } from '../../data/fixture.ts';
import { household, show, tap, type } from '../household/show.tsx';

const names = () =>
  screen.getAllByRole<HTMLInputElement>('textbox', { name: /^(You|Person)/ }).map((i) => i.value);

test('says that the list gives nobody access', async () => {
  await show(section);
  expect(screen.getByText(/This list gives nobody access/)).toBeDefined();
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
