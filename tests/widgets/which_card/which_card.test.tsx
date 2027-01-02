import '../../ui/helpers.ts';
import { act, fireEvent, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { freezeToday, openApp, testSession } from '../../app/session.tsx';
import { household } from '../../which-card/fixture.ts';

vi.mock('../../../src/catalog/index.ts', async () => {
  const fixture = await import('../../which-card/fixture.ts');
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

test('it sits on Today without taking the focus, and answers there', async () => {
  openApp('/', testSession(household()));
  const input = await screen.findByRole('textbox', { name: 'Shop or purchase' });
  expect(screen.getByRole('heading', { level: 2, name: 'Which card?' })).toBeDefined();
  expect(document.activeElement).not.toBe(input);
  await act(async () => {
    fireEvent.change(input, { target: { value: 'coffee' } });
  });
  expect(screen.getByText('3x PTS on dining')).toBeDefined();
  expect(screen.getByRole('heading', { level: 3, name: 'Earning rates' })).toBeDefined();
  const result = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(result.violations).toEqual([]);
});
