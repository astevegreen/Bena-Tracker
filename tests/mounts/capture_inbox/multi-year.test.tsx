import '../../ui/helpers.ts';
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CardTemplate } from '../../../src/shared/domain/index.ts';
import { freezeToday, openApp } from '../../app/session.tsx';
import { claim, fixtureHousehold, PLAIN_CARD } from '../../data/fixture.ts';
import { capture, inboxSession, tap } from './inbox.tsx';

vi.mock('../../../src/catalog/index.ts', async () => {
  const { testCatalog } = await import('../../app/session.tsx');
  const travel = testCatalog.cards['example/travel'] as CardTemplate;
  const benefit = {
    id: 'entry-fee',
    name: 'Entry fee',
    category: 'travel',
    frequency: 'multi_year' as const,
    everyYears: 4,
    valueCents: 12_000,
  };
  const catalog = {
    ...testCatalog,
    cards: { ...testCatalog.cards, 'example/travel': { ...travel, benefits: [benefit] } },
  };
  return { loadCatalog: () => Promise.resolve(catalog) };
});

beforeEach(() => {
  freezeToday();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('an earlier purchase shares a long window with a claim made after it', async () => {
  const data = fixtureHousehold();
  data.ledger = [
    claim({
      eventId: 'later-claim',
      cardInstanceId: PLAIN_CARD,
      benefitId: 'entry-fee',
      periodKey: 'MY2030-03-15',
      claimedOn: '2030-03-15',
      amountCents: 5_000,
    }),
  ];
  const earlier = capture({
    id: 'cap-1',
    card: 'Example 2',
    capturedAt: '2030-03-10T19:00:00.000Z',
  });
  openApp('/', inboxSession([earlier], data));
  await screen.findByRole('complementary', { name: 'Purchases to confirm' });
  await tap('Review');
  await tap('Confirm and log: Corner Market, $12');
  expect(await screen.findByRole('button', { name: /\$70 credit/ })).toBeDefined();
});
