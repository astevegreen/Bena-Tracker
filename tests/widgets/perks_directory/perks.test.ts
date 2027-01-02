import { describe, expect, test } from 'vitest';
import {
  benefitSignUps,
  bySummary,
  filterPerks,
  heldCards,
  joinPerks,
  perkSignUp,
  type PerkEntry,
  type PerkOnCard,
} from '../../../src/widgets/perks_directory/perks.ts';
import { startsEveryWord } from '../../../src/widgets/perks_directory/words.ts';
import { card, catalog, household, JAMIE, ROBIN } from './fixture.ts';

const TODAY = '2030-03-15';
const held = heldCards(catalog, household().cards, TODAY);
const entry = (name: string) => joinPerks(held).find((one) => one.name === name);

test('the same perk on two cards is one entry with both', () => {
  const lounge = entry('Lounge pass');
  expect(lounge?.on.map((one) => one.held.card.label)).toEqual(['Card A', 'Card B']);
  expect(bySummary(lounge as PerkEntry).map((group) => group.summary)).toEqual([
    'Airport lounge entry.',
    'Four visits a year.',
  ]);
});

test('a per-person perk covers each holder, a shared one nobody in particular', () => {
  const [own, shared] = (entry('Lounge pass') as PerkEntry).on;
  expect(own?.covers).toEqual([ROBIN, JAMIE]);
  expect(shared?.covers).toEqual([]);
  expect(perkSignUp(own as PerkOnCard)?.members).toEqual([ROBIN, JAMIE]);
  expect(perkSignUp(shared as PerkOnCard)).toBeUndefined();
});

test('a closed card and an unknown product give nothing', () => {
  const cards = [card('gone', { status: 'closed' }), card('odd', { templateId: 'example/nope' })];
  expect(heldCards(catalog, cards, TODAY)).toEqual([]);
});

test('a card that changed product is what it is on the day', () => {
  const changed = card('c', {
    templateId: 'example/daily',
    previousTemplates: [{ templateId: 'example/summit', until: '2030-03-01' }],
  });
  const on = (date: string) => heldCards(catalog, [changed], date)[0]?.template.id;
  expect(on('2030-03-01')).toBe('example/summit');
  expect(on('2030-03-02')).toBe('example/daily');
});

test('a credit that needs a sign-up is for the cardholder', () => {
  expect(benefitSignUps(held, TODAY)).toMatchObject([
    { kind: 'benefit', targetId: 'stream-credit', members: [ROBIN] },
  ]);
});

describe('filterPerks', () => {
  const names = (over: Partial<Parameters<typeof filterPerks>[1]>) =>
    filterPerks(joinPerks(held), { search: '', kind: 'all', cardId: '', ...over }).map(
      (one) => one.name,
    );

  test('finds by every typed word, across name, summary and card', () => {
    expect(names({ search: 'airp loun' })).toEqual(['Lounge pass']);
    expect(names({ search: 'daily' })).toEqual(['Lounge pass']);
    expect(names({ search: 'nothing' })).toEqual([]);
  });

  test('narrows by kind and by card', () => {
    expect(names({ kind: 'dining' })).toEqual(['Early tables']);
    expect(names({ cardId: 'card-b' })).toEqual(['Lounge pass']);
  });
});

test('a word far into a long text is still found', () => {
  const long = `${'Entry on the day of travel. '.repeat(8)}Showers included.`;
  expect(startsEveryWord('shower', long)).toBe(true);
});
