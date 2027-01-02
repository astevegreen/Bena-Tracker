import { existsSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/catalog/index.ts';
import { assembleCatalog, catalogFileId } from '../../src/shared/catalog/files.ts';
import { readCatalog } from '../../tools/catalog/read.ts';
import { validateCatalog } from '../../tools/catalog/validate.ts';

const TODAY = '2027-01-01';
const CARD = 'catalog/cards/acme/everyday.json';
const dir = path.resolve(import.meta.dirname, '../../catalog');

type Json = Record<string, unknown>;

const category = (id: string, parentId?: string): Json => ({
  id,
  name: id,
  order: 10,
  ...(parentId ? { parentId } : {}),
  keywords: [],
});

const benefit = (over: Json = {}): Json => ({
  id: 'credit',
  name: 'Credit',
  category: 'dining',
  frequency: 'monthly',
  valueCents: 1000,
  ...over,
});

/** A small made-up catalog that passes. */
const files = (card: Json = {}, more: Record<string, unknown> = {}): Record<string, unknown> => ({
  'catalog/categories/everything-else.json': category('everything-else'),
  'catalog/categories/dining.json': category('dining'),
  'catalog/currencies/points.json': {
    id: 'points',
    name: 'Points',
    shortName: 'Pts',
    kind: 'points',
  },
  'catalog/protections/trip-delay.json': {
    id: 'trip-delay',
    name: 'Trip delay',
    summary: 'Delays.',
    keywords: ['delay'],
  },
  'catalog/loyalty/stays.json': {
    id: 'stays',
    name: 'Stays',
    kind: 'hotel',
    url: 'https://example.com/stays',
  },
  [CARD]: {
    $schema: '../../schema/card.schema.json',
    id: 'acme/everyday',
    name: 'Everyday',
    issuerId: 'acme',
    issuerName: 'Acme',
    network: 'visa',
    isBusiness: false,
    countsToward524: true,
    annualFeeCents: 0,
    foreignTransactionFeePercent: 0,
    earningRates: [
      { id: 'base', categoryIds: ['everything-else'], multiplier: 1, currencyId: 'points' },
    ],
    benefits: [benefit()],
    protections: [{ ruleId: 'trip-delay', terms: 'Terms.' }],
    loyalty: [{ programId: 'stays', tier: 'Gold' }],
    perks: [],
    sources: [{ url: 'https://example.com/card', checkedOn: TODAY }],
    ...card,
  },
  ...more,
});

const rate = (over: Json = {}): Json => ({
  id: 'dining',
  categoryIds: ['dining'],
  multiplier: 3,
  currencyId: 'points',
  ...over,
});
const base = rate({ id: 'base', categoryIds: ['everything-else'], multiplier: 1 });
const rotating = (over: Json = {}): Json => ({
  id: 'quarterly',
  multiplier: 5,
  currencyId: 'points',
  activationRequired: true,
  quarters: { '2027-Q1': { categoryIds: ['dining'], label: 'Dining' } },
  ...over,
});

const problems = (card: Json = {}, more: Record<string, unknown> = {}) =>
  validateCatalog(files(card, more), TODAY);

describe('validateCatalog', () => {
  it('passes the made-up catalog', () => {
    expect(problems({ rotating: rotating() })).toEqual([]);
  });

  it('names the file and the field', () => {
    expect(problems({ annualFeeCents: 'free' })).toEqual([
      expect.stringMatching(/^catalog\/cards\/acme\/everyday\.json: annualFeeCents: /),
    ]);
  });

  const broken: [string, Json, string][] = [
    ['an unknown key', { colour: 'blue' }, 'colour'],
    ['an unknown key deep down', { benefits: [benefit({ amount: 1 })] }, 'amount'],
    ['an id that is not the path', { id: 'acme/other' }, ': id: '],
    ['an issuer that is not the folder', { issuerId: 'other' }, 'issuerId'],
    [
      'an unknown category on a rate',
      { earningRates: [base, rate({ categoryIds: ['moon'] })] },
      'earningRates.1.categoryIds',
    ],
    [
      'an unknown category on a benefit',
      { benefits: [benefit({ spendCategoryIds: ['moon'] })] },
      'spendCategoryIds',
    ],
    [
      'an unknown category in a quarter',
      { rotating: rotating({ quarters: { '2027-Q1': { categoryIds: ['moon'], label: 'x' } } }) },
      'rotating.quarters.2027-Q1.categoryIds',
    ],
    [
      'an unknown currency on a rate',
      { earningRates: [base, rate({ currencyId: 'shells' })] },
      'earningRates.1.currencyId',
    ],
    [
      'an unknown currency on the rotating schedule',
      { rotating: rotating({ currencyId: 'shells' }) },
      'rotating.currencyId',
    ],
    ['an unknown rule', { protections: [{ ruleId: 'nope', terms: 'x' }] }, 'protections.0.ruleId'],
    [
      'an unknown programme',
      { loyalty: [{ programId: 'nope', tier: 'x' }] },
      'loyalty.0.programId',
    ],
    ['two rates with one id', { earningRates: [base, rate({ id: 'base' })] }, 'earningRates.1.id'],
    ['a rate sharing the rotating id', { rotating: rotating({ id: 'base' }) }, 'rotating.id'],
    [
      'a rate that ends before it starts',
      {
        earningRates: [base, rate({ effectiveFrom: '2027-02-01', effectiveTo: '2027-01-01' })],
      },
      'earningRates.1.effectiveTo: is before effectiveFrom',
    ],
    [
      'a rate that ends on a day that does not exist',
      { earningRates: [base, rate({ effectiveTo: '2027-02-29' })] },
      'earningRates.1.effectiveTo: "2027-02-29" is not a real day',
    ],
    ['no base rate', { earningRates: [rate()] }, 'found 0'],
    [
      'two base rates',
      { earningRates: [base, rate({ categoryIds: ['everything-else'] })] },
      'found 2',
    ],
    [
      'versions that overlap',
      {
        benefits: [
          benefit({ effectiveTo: '2027-06-30' }),
          benefit({ effectiveFrom: '2027-06-30' }),
        ],
      },
      'overlaps',
    ],
    [
      'a version that ends before it starts',
      { benefits: [benefit({ effectiveFrom: '2027-02-01', effectiveTo: '2027-01-01' })] },
      'is before effectiveFrom',
    ],
    [
      'multi_year without everyYears',
      { benefits: [benefit({ frequency: 'multi_year' })] },
      'everyYears',
    ],
    ['everyYears without multi_year', { benefits: [benefit({ everyYears: 4 })] }, 'everyYears'],
    [
      'month values on a yearly credit',
      { benefits: [benefit({ frequency: 'annual', monthlyValueCents: { '12': 5 } })] },
      'monthlyValueCents',
    ],
    [
      'a quarter key in another form',
      { rotating: rotating({ quarters: { '2027-1': { categoryIds: ['dining'], label: 'x' } } }) },
      'rotating.quarters',
    ],
    [
      'a day that does not exist',
      { benefits: [benefit({ effectiveFrom: '2027-02-29' })] },
      'is not a real day',
    ],
    [
      'a source checked tomorrow',
      { sources: [{ url: 'https://example.com/card', checkedOn: '2027-01-02' }] },
      'sources.0.checkedOn: is in the future',
    ],
    ['no source', { sources: [] }, 'sources'],
    ['a part of a cent', { benefits: [benefit({ valueCents: 9.5 })] }, 'valueCents'],
    [
      'a plain http link',
      { sources: [{ url: 'http://example.com/card', checkedOn: TODAY }] },
      'sources.0.url',
    ],
    [
      'two perks with one id',
      {
        perks: [
          { id: 'a', kind: 'other', name: 'A', summary: 'A.' },
          { id: 'a', kind: 'other', name: 'B', summary: 'B.' },
        ],
      },
      'perks.1.id',
    ],
  ];

  it.each(broken)('rejects %s', (_, card, expected) => {
    const found = problems(card);
    expect(found.join('\n')).toContain(expected);
    expect(found.every((p) => p.startsWith(`${CARD}: `))).toBe(true);
  });

  it('lets a rate be for some merchants and for a time', () => {
    const limited = rate({ merchants: ['Example Rides'], effectiveTo: '2027-09-30' });
    expect(validateCatalog(files({ earningRates: [base, limited] }), TODAY)).toEqual([]);
  });

  it('lets one version follow another', () => {
    expect(
      problems({
        benefits: [
          benefit({ effectiveTo: '2027-06-30' }),
          benefit({ effectiveFrom: '2027-07-01', valueCents: 2000 }),
        ],
      }),
    ).toEqual([]);
  });

  it('lets a bonus family name a card the catalog does not have', () => {
    expect(problems({ bonusEligibility: { familyTemplateIds: ['acme/later'] } })).toEqual([]);
  });

  it('rejects a parent that does not exist', () => {
    const more = { 'catalog/categories/dining.json': category('dining', 'moon') };
    expect(problems({}, more)).toEqual([
      'catalog/categories/dining.json: parentId: no category "moon"',
    ]);
  });

  it('rejects parents that go round', () => {
    const more = {
      'catalog/categories/dining.json': category('dining', 'brunch'),
      'catalog/categories/brunch.json': category('brunch', 'dining'),
    };
    expect(problems({}, more)).toEqual([
      expect.stringContaining('catalog/categories/brunch.json: parentId'),
      expect.stringContaining('catalog/categories/dining.json: parentId'),
    ]);
  });
});

describe('the catalog in the repository', () => {
  const read = readCatalog(dir);

  // The first load compiles every card file, which takes seconds on a busy computer: setup, not what a test times.
  beforeAll(async () => {
    await loadCatalog();
  }, 60_000);

  it('passes', () => {
    expect(validateCatalog(read.files)).toEqual([]);
  });

  it('points every file at its schema', () => {
    for (const [name, value] of Object.entries(read.files)) {
      const { $schema } = value as { $schema?: string };
      expect($schema, name).toBeDefined();
      expect(existsSync(path.join(dir, '..', path.dirname(name), $schema ?? '')), name).toBe(true);
    }
  });

  it('leaves the schema key out of what it assembles', () => {
    const assembled = assembleCatalog(files());
    expect(assembled.cards['acme/everyday']).not.toHaveProperty('$schema');
    expect(JSON.stringify(read.catalog)).not.toContain('$schema');
  });

  it('is what the app loads, once', async () => {
    const catalog = await loadCatalog();
    expect(catalog).toEqual(read.catalog);
    await expect(loadCatalog()).resolves.toBe(catalog);
    const kinds = Object.keys(read.files).map((name) => catalogFileId(name)?.kind);
    expect(kinds).not.toContain(undefined);
  });
});
