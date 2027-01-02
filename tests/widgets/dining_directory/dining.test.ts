import { expect, test } from 'vitest';
import type { CardTemplate, Catalog, DiningSpot } from '../../../src/shared/domain/index.ts';
import {
  creditedProgrammes,
  listFor,
  mapsSearch,
  orderProgrammes,
  PROGRAMMES,
  programmeName,
} from '../../../src/widgets/dining_directory/programmes.ts';
import {
  checkDraft,
  detailsOf,
  draftOf,
  findSpots,
  patchOf,
} from '../../../src/widgets/dining_directory/spots.ts';
import { testCatalog } from '../../app/session.tsx';
import { fixtureHousehold, TODAY } from '../../data/fixture.ts';

test('the map search encodes what was typed', () => {
  expect(mapsSearch(' São Paulo & Co ')).toBe(
    'https://www.google.com/maps/search/?api=1&query=restaurants%20in%20S%C3%A3o%20Paulo%20%26%20Co',
  );
  expect(mapsSearch('  ')).toBe('https://www.google.com/maps/search/?api=1&query=restaurants');
});

test('each programme links to a secure page', () => {
  for (const { url } of PROGRAMMES) expect(new URL(url).protocol).toBe('https:');
});

const [resy, openTable] = PROGRAMMES as [(typeof PROGRAMMES)[number], (typeof PROGRAMMES)[number]];

test.each([
  ['Chicago', 3, 'Chicago'],
  [' st louis, MO ', 48, 'St. Louis'],
  ['New York, NY', 8, 'New York City'],
  ['washington, D.C.', 9, 'Washington DC'],
  ['Boston', 7, 'Greater Boston'],
  ['Portland, OR', 11, 'Portland'],
])('OpenTable opens the metro that %j names', (city, id, metro) => {
  expect(listFor(openTable, city)).toEqual({ url: `${openTable.url}?metroId=${id}`, metro });
});

test.each(['', 'Springfield', 'Portland', 'Columbus', 'Portland, ME', 'Columbus, Georgia', 'Chic'])(
  '%j gets the general page, not a guess',
  (city) => {
    expect(listFor(openTable, city)).toEqual({ url: openTable.url });
  },
);

test('Resy always gets its general credit page', () => {
  expect(listFor(resy, 'Chicago')).toEqual({ url: 'https://resy.com/resycredit' });
});

function catalogWith(benefits: CardTemplate['benefits']): Catalog {
  const template = testCatalog.cards['example/travel'] as CardTemplate;
  return {
    ...testCatalog,
    cards: { ...testCatalog.cards, 'example/travel': { ...template, benefits } },
  };
}

const credit = (merchants: string[], over: object = {}) => ({
  id: 'table-credit',
  name: 'Table credit',
  category: 'dining' as const,
  frequency: 'annual' as const,
  valueCents: 1_000,
  merchants,
  ...over,
});

const ids = (catalog: Catalog, cards = fixtureHousehold().cards) => [
  ...creditedProgrammes(cards, catalog, TODAY),
];

test('a dining credit puts its programme first', () => {
  const catalog = catalogWith([credit(['OpenTable Exclusive Tables'])]);
  expect(ids(catalog)).toEqual(['opentable']);
  expect(orderProgrammes(new Set(['opentable'])).map(({ id }) => id)).toEqual([
    'opentable',
    'resy',
  ]);
  expect(orderProgrammes(new Set()).map(({ id }) => id)).toEqual(['resy', 'opentable']);
});

test('only open cards, credits in force and dining credits count', () => {
  const closed = fixtureHousehold().cards.map((card) => ({ ...card, status: 'closed' as const }));
  expect(ids(catalogWith([credit(['Resy'])]), closed)).toEqual([]);
  expect(ids(catalogWith([credit(['Resy'], { effectiveTo: '2030-03-14' })]))).toEqual([]);
  expect(ids(catalogWith([credit(['Resy'], { effectiveFrom: '2030-03-16' })]))).toEqual([]);
  expect(ids(catalogWith([credit(['Resy'], { category: 'travel' })]))).toEqual([]);
  expect(ids(catalogWith([credit(['Resy', 'Tock'])]))).toEqual(['resy']);
});

test('a programme this version does not know keeps its stored name', () => {
  expect(programmeName('opentable')).toBe('OpenTable');
  expect(programmeName('tock')).toBe('tock');
});

const spot = (name: string, city: string, over: Partial<DiningSpot> = {}): DiningSpot => ({
  id: name,
  name,
  city,
  program: 'resy',
  addedBy: 'robin',
  ...over,
});

const SPOTS = [
  spot('Zed Diner', 'Springfield'),
  spot('Café Élan', 'Shelbyville', { cuisine: 'French', notes: 'Quiet booth' }),
  spot('apple Room', 'Shelbyville', { program: 'opentable' }),
  spot('Nonna’s', 'Springfield, XX'),
];

const names = (query: string, city = '') => findSpots(SPOTS, query, city).map(({ name }) => name);

test('search ignores capitals, accents and curly apostrophes, over every shown fact', () => {
  expect(names('cafe elan')).toEqual(['Café Élan']);
  expect(names('FRENCH quiet')).toEqual(['Café Élan']);
  expect(names('opentable')).toEqual(['apple Room']);
  expect(names("nonna's")).toEqual(['Nonna’s']);
  expect(names('shelbyville')).toEqual(['apple Room', 'Café Élan']);
  expect(names('pizza')).toEqual([]);
});

test('the chosen city comes first, then by name', () => {
  expect(names('')).toEqual(['apple Room', 'Café Élan', 'Nonna’s', 'Zed Diner']);
  expect(names('', 'springfield')).toEqual(['Nonna’s', 'Zed Diner', 'apple Room', 'Café Élan']);
});

const filled = { ...draftOf(undefined, 'Springfield'), name: 'Example Table', program: 'resy' };

test('a draft needs a name, a city and a programme', () => {
  expect(Object.keys(checkDraft(draftOf(undefined, '')))).toEqual(['name', 'city', 'program']);
  expect(checkDraft(filled)).toEqual({});
});

test.each([
  'javascript:alert(1)',
  'example.com',
  'https://',
  'https://exa mple.com',
  'ftp://example.com',
  'https://example.com/a\nb',
])('the link %j is refused', (url) => {
  expect(checkDraft({ ...filled, url }).url).toBeDefined();
});

test('the draft stops at the storage limits', () => {
  const long = 'x'.repeat(201);
  const errors = checkDraft({
    ...filled,
    name: long,
    city: long,
    cuisine: long,
    url: `https://example.com/${'x'.repeat(2000)}`,
    notes: 'x'.repeat(4001),
  });
  expect(Object.keys(errors)).toEqual(['name', 'city', 'cuisine', 'url', 'notes']);
  expect(checkDraft({ ...filled, name: 'x'.repeat(200) })).toEqual({});
});

test('empty optional fields are left out, and a patch clears them with null', () => {
  expect(detailsOf({ ...filled, cuisine: '  ' })).toEqual({
    name: 'Example Table',
    city: 'Springfield',
    program: 'resy',
  });
  const opened = { ...filled, cuisine: 'Thai', notes: 'Patio' };
  expect(patchOf(opened, { ...opened, cuisine: '', name: 'New name ' })).toEqual({
    name: 'New name',
    cuisine: null,
  });
  expect(patchOf(opened, opened)).toEqual({});
});
