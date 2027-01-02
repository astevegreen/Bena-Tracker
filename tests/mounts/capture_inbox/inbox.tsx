// The made-up household with purchases waiting in the inbox, and the ways the tests act on it.
import { act, fireEvent, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { expect, vi } from 'vitest';
import { createDemoService } from '../../../src/data/demo/service.ts';
import type { HouseholdService } from '../../../src/data/service.ts';
import { ServiceError, type Capture } from '../../../src/shared/api/index.ts';
import type { HouseholdData, LedgerEvent } from '../../../src/shared/domain/index.ts';
import { testSession, type TestSession } from '../../app/session.tsx';
import { fixtureHousehold } from '../../data/fixture.ts';

export const capture = (over: Partial<Capture> & { id: string }): Capture => ({
  merchant: 'Corner Market',
  amountCents: 1_200,
  card: 'Example 1',
  capturedAt: '2030-03-14T19:00:00.000Z',
  ...over,
});

export const offline = () =>
  Promise.reject(new ServiceError('offline', 'The server could not be reached.'));

export interface InboxSession extends TestSession {
  list: ReturnType<typeof vi.fn<HouseholdService['captures']['list']>>;
  resolve: ReturnType<typeof vi.fn<HouseholdService['captures']['resolve']>>;
}

export function inboxSession(
  captures: Capture[],
  data: HouseholdData = fixtureHousehold(),
): InboxSession {
  const demo = createDemoService({ captures });
  const list = vi.fn(demo.captures.list);
  const resolve = vi.fn(demo.captures.resolve);
  const session = testSession(data, { service: { ...demo, captures: { list, resolve } } });
  return Object.assign(session, { list, resolve });
}

export function ledgerOf(session: TestSession): readonly LedgerEvent[] {
  let found: readonly LedgerEvent[] = [];
  session.repository.ledger.since('2000-01-01').watch((events) => {
    found = events;
  })();
  return found;
}

export const cardOf = async (session: TestSession, id: string) => {
  const { data } = await session.repository.exportBackup();
  return data.cards.find((card) => card.id === id);
};

export const offersOf = async (session: TestSession) =>
  (await session.repository.exportBackup()).data.offers;

export const tap = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

export const type = (label: string | RegExp, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });

export const banner = () => screen.queryByRole('complementary', { name: 'Purchases to confirm' });

export const sheet = () => within(screen.getByRole('dialog'));

export async function expectNoAxeViolations() {
  vi.useRealTimers();
  const results = await axe.run(document.body, {
    // jsdom computes no colours, and an open dialog makes the rest of the page inert in a real browser.
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(results.violations).toEqual([]);
}
