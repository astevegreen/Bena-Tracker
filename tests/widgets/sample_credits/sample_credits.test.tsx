import '../../ui/helpers.ts';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { catalogMock, freezeToday, openApp, testSession } from '../../app/session.tsx';

vi.mock('../../../src/catalog/index.ts', () => catalogMock());

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

test('it logs what is left of a credit, and Undo brings it back', async () => {
  openApp('/', testSession());
  // $25 a month, of which the fixture has used $10.
  expect(
    await within(await screen.findByRole('region', { name: 'Some credits left' })).findByText(
      '$15',
    ),
  ).toBeDefined();
  await tap('Log Dining credit, Example 1');
  expect(screen.getByText('Logged $15 · Dining credit')).toBeDefined();
  expect(screen.getByText('Every credit is used')).toBeDefined();
  await tap('Undo');
  expect(
    await within(await screen.findByRole('region', { name: 'Some credits left' })).findByText(
      '$15',
    ),
  ).toBeDefined();
});
