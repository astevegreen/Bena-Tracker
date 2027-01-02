import { act, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import section from '../../../src/settings/sections/household/index.tsx';
import { matchingZones } from '../../../src/settings/sections/household/time-zone-sheet.tsx';
import { household, show, tap, type } from './show.tsx';
import { IN_TOAST } from '../../ui/in-toast.ts';

const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

test('fee-waived mode says what it hides, and saves that field alone', async () => {
  const { session } = await show(section);
  const patch = vi.spyOn(session.repository.settings, 'patch');
  const toggle = screen.getByRole('switch', {
    name: 'Fee-waived mode',
    description: /verdicts are then hidden\. A card can override/,
  });
  await act(async () => toggle.click());
  expect(patch).toHaveBeenCalledWith({ feeWaived: true });
  expect(toggle.getAttribute('aria-checked')).toBe('true');
});

test('saving writes only what this person changed', async () => {
  const { session } = await show(section);
  const patch = vi.spyOn(session.repository.settings, 'patch');
  type('Household name', '  The Examples ');
  // Someone else changes the area meanwhile: the untouched field shows it, and saving leaves it alone.
  await act(() => session.repository.settings.patch({ homeArea: 'Shelbyville' }));
  patch.mockClear();
  expect(value('General area (optional)')).toBe('Shelbyville');
  await tap('Save');
  expect(patch).toHaveBeenCalledExactlyOnceWith({ name: 'The Examples' });
  expect((await household(session)).settings).toMatchObject({
    name: 'The Examples',
    homeArea: 'Shelbyville',
  });
});

test('typing and then taking it back saves nothing', async () => {
  const { session } = await show(section);
  const patch = vi.spyOn(session.repository.settings, 'patch');
  type('General area (optional)', 'Elsewhere');
  type('General area (optional)', 'Springfield');
  await tap('Save');
  expect(patch).not.toHaveBeenCalled();
  expect(screen.getByText('Nothing to save.', IN_TOAST)).toBeDefined();
});

test('an emptied area is cleared, and an emptied name is refused', async () => {
  const { session } = await show(section);
  type('Household name', ' ');
  await tap('Save');
  expect(screen.getByText('Give the household a name.')).toBeDefined();
  expect(document.activeElement).toBe(screen.getByLabelText('Household name'));

  type('Household name', 'Example household');
  type('General area (optional)', '');
  await tap('Save');
  expect((await household(session)).settings).not.toHaveProperty('homeArea');
});

test('a street address is discouraged, a ZIP code is not', async () => {
  await show(section);
  type('General area (optional)', '12 Example Street');
  expect(screen.getByText(/looks like a street address/)).toBeDefined();
  type('General area (optional)', '02134');
  expect(screen.queryByText(/looks like a street address/)).toBeNull();
});

test('the time zone is searched, picked and saved', async () => {
  const { session } = await show(section);
  await tap('Change');
  expect(screen.getByText(/This device is in/)).toBeDefined();
  type('Search', 'buenos aires');
  await act(async () => screen.getByRole('radio', { name: /Buenos Aires/ }).click());
  const sheet = within(screen.getByRole('dialog'));
  await act(async () => sheet.getByRole('button', { name: 'Save' }).click());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((await household(session)).settings.timezone).toContain('Buenos_Aires');
});

test('closing the zone list with no other zone writes nothing', async () => {
  const { session } = await show(section);
  const patch = vi.spyOn(session.repository.settings, 'patch');
  await tap('Change');
  type('Search', 'zzzz');
  expect(screen.getByText('No time zone matches.')).toBeDefined();
  await tap('Close');
  expect(patch).not.toHaveBeenCalled();
});

test('the search takes words in any order', () => {
  const zones = ['America/New_York', 'America/North_Dakota/New_Salem', 'Europe/London'];
  expect(matchingZones(zones, 'york new')).toEqual(['America/New_York']);
  expect(matchingZones(zones, 'new')).toHaveLength(2);
  expect(matchingZones(zones, '  ')).toEqual(zones);
});
