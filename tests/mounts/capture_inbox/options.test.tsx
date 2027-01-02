import { expect, test } from 'vitest';
import { purchaseDay } from '../../../src/mounts/capture_inbox/logged.ts';
import { matchCard } from '../../../src/mounts/capture_inbox/options.ts';
import type { CardTemplate, Catalog } from '../../../src/shared/domain/index.ts';
import { testCatalog } from '../../app/session.tsx';
import { CARD, fixtureHousehold, JAMIE, PLAIN_CARD, ROBIN, TODAY } from '../../data/fixture.ts';
import { capture } from './inbox.tsx';

const named = (everyday: string, travel: string): Catalog => ({
  ...testCatalog,
  cards: {
    'example/everyday': {
      ...(testCatalog.cards['example/everyday'] as CardTemplate),
      name: everyday,
    },
    'example/travel': { ...(testCatalog.cards['example/travel'] as CardTemplate), name: travel },
  },
});

const { cards } = fixtureHousehold();
const match = (hint: string, catalog: Catalog, memberId = ROBIN) =>
  matchCard(hint, cards, catalog, TODAY, memberId);

test('the product’s name picks the card, and a whole name beats a part of one', () => {
  const catalog = named('Gold Card', 'Sky Gold Card');
  expect(match('Sky Gold', catalog)).toBe(PLAIN_CARD);
  expect(match('Gold Card', catalog)).toBe(CARD);
  expect(match('Sky', catalog)).toBe(PLAIN_CARD);
  expect(match('Silver', catalog)).toBeUndefined();
});

test('of two cards with the name, the one the member carries is picked', () => {
  const catalog = named('Blue Card', 'Blue Card');
  expect(match('Blue', catalog, ROBIN)).toBe(CARD);
  expect(match('Blue', catalog, JAMIE)).toBe(PLAIN_CARD);
  expect(match('Blue', catalog, 'someone-else')).toBeUndefined();
});

test('a phone whose clock is ahead counts as today', () => {
  const ahead = capture({ id: 'cap-1', capturedAt: '2030-04-02T12:00:00.000Z' });
  expect(purchaseDay(ahead, 'America/New_York', TODAY)).toBe(TODAY);
});

test('the last digits from a notification pick the card that has them in its label', () => {
  const cards = fixtureHousehold().cards.map((card) =>
    card.id === PLAIN_CARD ? { ...card, label: 'Blue card 1234' } : card,
  );
  const pick = (hint: string) => matchCard(hint, cards, testCatalog, TODAY, JAMIE);
  expect(pick('•• 1234')).toBe(PLAIN_CARD);
  expect(pick('•• 9999')).toBeUndefined();
});
