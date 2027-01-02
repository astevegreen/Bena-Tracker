import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/catalog/index.ts';
import { buildDemoSeed } from '../../src/data/demo/seed/index.ts';
import {
  checkBackup,
  MAX_BACKUP_BYTES,
  readBackupFile,
  readBackupText,
} from '../../src/import/check.ts';
import {
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_LAYOUT,
  DEFAULT_PUSH_PREFERENCES,
  type HouseholdData,
} from '../../src/shared/domain/index.ts';
import { claim, fixtureHousehold } from '../data/fixture.ts';
import { at, backupOf, partialFile } from './files.ts';

const problemsOf = (value: unknown): string => {
  const result = checkBackup(value);
  if (result.ok) throw new Error('The file passed.');
  return result.problems.join('\n');
};

const accepted = (value: unknown) => {
  const result = checkBackup(value);
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.backup;
};

/** The fixture's file with one change. */
const changed = (change: (data: HouseholdData) => void) => {
  const backup = backupOf(structuredClone(fixtureHousehold()));
  change(backup.data);
  return backup;
};

/** The same, with values that the types don't allow. */
const broken = (part: keyof HouseholdData, fields: Record<string, unknown>) =>
  changed((data) => {
    const target = data[part];
    Object.assign((Array.isArray(target) ? target[0] : target) as object, fields);
  });

// The first load compiles every card file, which takes seconds on a busy computer: setup, not what a test times.
let catalog: Awaited<ReturnType<typeof loadCatalog>>;
beforeAll(async () => {
  catalog = await loadCatalog();
}, 60_000);

describe('a good backup', () => {
  it('passes, with everything in it', () => {
    const backup = accepted(backupOf());
    expect(backup.partial).toBe(false);
    expect(backup.data).toEqual(fixtureHousehold());
  });

  it('passes with every optional field', () => {
    accepted(
      changed((data) => {
        Object.assign(data.cards[0] as object, {
          perCardholderMemberIds: ['robin'],
          feeWaived: true,
          status: 'closed',
          closedOn: '2030-03-01',
          previousTemplates: [{ templateId: 'example/starter', until: '2030-02-01' }],
          spendByPeriod: {
            '2030': { cents: -5 },
            CY2030: { cents: 100, asOf: '2030-03-01', setAt: '2030-03-02T09:00:00.000Z' },
          },
          rotatingCategories: { '2030-Q1': ['groceries'] },
          capReached: { 'a rate.with/dots': { '2030-Q1': true } },
          chosenCategories: { choice: ['dining'] },
        });
        Object.assign(data.ledger[0] as object, {
          memberId: 'robin',
          originalUpdatedBy: 'jamie',
          status: 'pending',
          spend: { cents: 100, signupBonus: false, periodKeys: ['2030'] },
          externalUrl: 'https://bank.example.com/receipt',
        });
        data.aliases = [
          { id: 'taco stand', categoryIds: ['dining'], source: 'ai', lastUsedOn: '2030-03-10' },
        ];
        data.preferences = [
          {
            id: 'robin',
            themeId: 'ledger-light',
            layout: DEFAULT_LAYOUT,
            calendar: DEFAULT_CALENDAR_PREFERENCES,
            push: DEFAULT_PUSH_PREFERENCES,
          },
        ];
      }),
    );
  });

  it('passes for the whole demo household', async () => {
    const seed = buildDemoSeed('2027-03-15', catalog);
    accepted(JSON.parse(JSON.stringify(backupOf(seed.data))));
  });

  it('fills in preferences that storage left out', () => {
    const backup = accepted(
      changed((data) => {
        data.preferences = [{ id: 'robin' } as never];
      }),
    );
    expect(backup.data.preferences).toEqual([
      { id: 'robin', calendar: DEFAULT_CALENDAR_PREFERENCES, push: DEFAULT_PUSH_PREFERENCES },
    ]);
  });

  it('reads a file with a byte order mark', async () => {
    const result = await readBackupFile(new Blob([`\uFEFF${JSON.stringify(backupOf())}`]));
    expect(result.ok).toBe(true);
  });
});

describe('a file that is not a backup', () => {
  it('is refused before it is read when it is too large', async () => {
    const file = { size: MAX_BACKUP_BYTES + 1, text: () => Promise.reject(new Error('read')) };
    const result = await readBackupFile(file as unknown as Blob);
    expect(result).toEqual({ ok: false, problems: [expect.stringContaining('larger than 20 MB')] });
  });

  it.each([
    ['cut off', JSON.stringify(backupOf()).slice(0, 200), 'isn’t valid JSON'],
    ['a spreadsheet', 'Card,Amount\r\nOne,5', 'isn’t valid JSON'],
    ['a list', '[1,2]', 'isn’t a Bena-Tracker backup'],
    ['a word', '"backup"', 'isn’t a Bena-Tracker backup'],
    ['other JSON', '{"name":"thing"}', 'has no version number'],
    ['deeply nested', `{"a":${'['.repeat(40)}${']'.repeat(40)}}`, 'nested far deeper'],
  ])('%s', (_name, text, words) => {
    const result = readBackupText(text);
    expect(result).toEqual({ ok: false, problems: [expect.stringContaining(words)] });
  });

  it('comes from a newer version of the app', () => {
    expect(problemsOf({ ...backupOf(), schemaVersion: 2 })).toMatch('newer version of the app');
  });

  it('misses a part, unless it says it is partial', () => {
    const { vouchers: _, ...data } = fixtureHousehold();
    expect(problemsOf({ ...backupOf(), data })).toMatch('"vouchers" is missing');
    accepted({ ...backupOf(), partial: true, data });
  });

  it('has an unknown part or field at the top', () => {
    expect(problemsOf({ ...backupOf(), secret: 1 })).toMatch('doesn\'t know: "secret"');
    expect(
      problemsOf({ ...backupOf(), data: { ...fixtureHousehold(), diningSearches: [] } }),
    ).toMatch('"diningSearches"');
  });
});

describe('a hostile file', () => {
  it.each(['__proto__', 'constructor', 'prototype'])('names a field %s', (key) => {
    // As text: an object literal would set the prototype and not a key.
    const text = JSON.stringify(backupOf()).replace(
      '"label":"Example 1"',
      `"label":"Example 1","capReached":{"${key}":{"polluted":true}}`,
    );
    const result = readBackupText(text);
    expect(result).toEqual({ ok: false, problems: [expect.stringContaining(`"${key}"`)] });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('is told where a link is not a web address, without repeating it', () => {
    const problems = problemsOf(
      broken('diningSpots', { url: 'javascript:alert(document.cookie)' }),
    );
    expect(problems).toMatch('Restaurant 1, "url" needs a web address that starts with http');
    expect(problems).not.toMatch('alert');
  });

  it('lists only the first problems', () => {
    const backup = changed((data) => {
      data.members = Array.from({ length: 30 }, (_, i) => ({ id: `m ${i}`, name: 'x', order: i }));
    });
    const result = checkBackup(backup);
    expect(result.ok ? [] : result.problems).toHaveLength(9);
    expect(problemsOf(backup)).toMatch('and 22 more problems');
  });
});

describe('a damaged file', () => {
  it.each<[string, ReturnType<typeof changed>, string]>([
    ['a missing field', broken('cards', { label: undefined }), 'Card 1, "label" is missing'],
    ['null', broken('cards', { notes: null }), 'Card 1, "notes" needs to be text'],
    ['an unknown field', broken('cards', { nmae: 'x' }), "Card 1 has a field this app doesn't"],
    ['a number as text', broken('members', { order: '1' }), 'Person 1, "order" needs a number'],
    ['a long name', broken('members', { name: 'x'.repeat(201) }), 'longer than 200 characters'],
    [
      'a day that does not exist',
      broken('cards', { openDate: '2030-02-30' }),
      'Card 1, "openDate"',
    ],
    ['a short time', broken('ledger', { updatedAt: '2030-03-02' }), 'Log entry 1, "updatedAt"'],
    ['a bad id', broken('cards', { id: 'a/b' }), 'Card 1, "id" needs an id'],
    ['a fraction of a cent', broken('ledger', { amountCents: 1.5 }), 'whole number of cents'],
    ['a negative amount', broken('offers', { rewardCents: -1 }), 'Offer 1, "rewardCents"'],
    [
      'a wrong choice',
      broken('vouchers', { kind: 'cash' }),
      'Voucher 1, "kind" needs to be one of',
    ],
    ['a wrong type of entry', broken('ledger', { type: 'edit' }), '"claim" or "void"'],
    ['a bad period', broken('ledger', { periodKey: '2030-13' }), 'Log entry 1, "periodKey"'],
    ['a bad period name', broken('cards', { spendByPeriod: { March: { cents: 1 } } }), 'Card 1'],
    // The database would take these, and the screens that name them would break.
    ['a period on no real day', broken('ledger', { periodKey: 'MY2028-13-01' }), '"periodKey"'],
    ['a period past June’s end', broken('ledger', { periodKey: 'MY2028-06-31' }), '"periodKey"'],
    ['a period too far off', broken('ledger', { periodKey: '9999-12' }), '"periodKey"'],
    ['a card year too far off', broken('ledger', { periodKey: 'CY9999' }), '"periodKey"'],
    ['a date too far off', broken('cards', { renewalDate: '9999-01-01' }), '"renewalDate"'],
    // Names that the database keeps for itself.
    ['a reserved id', broken('vouchers', { id: '__name__' }), '"__"'],
    ['a reserved rate name', broken('cards', { chosenCategories: { __x__: [] } }), '"__"'],
    [
      'a half-set counter',
      broken('cards', { spendByPeriod: { '2030': { cents: 1, asOf: '2030-03-01' } } }),
      '"asOf" and "setAt" together',
    ],
    ['an unknown zone', broken('settings', { timezone: 'Mars/Olympus' }), 'time zone this device'],
    ['too many carriers', broken('cards', { carriedBy: Array(21).fill('robin') }), 'more than 20'],
  ])('with %s', (_name, backup, words) => {
    expect(problemsOf(backup)).toMatch(words);
  });

  it('counts a character outside the basic plane once', () => {
    accepted(broken('members', { name: '🦊'.repeat(200) }));
  });

  it('repeats an id', () => {
    const problems = problemsOf(
      changed((data) => {
        data.cards.push(structuredClone(at(data.cards, 0)));
        data.ledger.push(claim({ eventId: 'march-claim' }));
      }),
    );
    expect(problems).toMatch('Card 3 has the same id as card 1');
    expect(problems).toMatch('Log entry 4 has the same id as log entry 3');
  });

  it('has a claim with the id of an undo', () => {
    expect(problemsOf(broken('ledger', { eventId: 'void-x' }))).toMatch('can’t start with "void-"');
  });
});

const undo = (eventId: string, voidsEventId: string, over = {}) => {
  const { type: _, amountCents: _a, status: _s, notes: _n, ...target } = claim({ eventId });
  return { ...target, type: 'void' as const, voidsEventId, ...over };
};

describe('undo entries', () => {
  it('get the id that follows from their claim, once each', () => {
    const backup = accepted(
      changed((data) => {
        data.ledger.push(undo('sample-void', 'march-claim'), undo('other-void', 'march-claim'));
      }),
    );
    expect(backup.data.ledger?.filter((e) => e.type === 'void').map((e) => e.eventId)).toEqual([
      'void-march-claim',
    ]);
  });

  it('must match their claim', () => {
    const backup = changed((data) => {
      data.ledger.push(undo('v', 'march-claim', { claimedOn: '2030-03-03' }));
    });
    expect(problemsOf(backup)).toMatch('Log entry 4 doesn’t match the claim it undoes');
  });

  it('cannot undo an undo', () => {
    const backup = changed((data) => {
      data.ledger.push(undo('v1', 'march-claim'), undo('v2', 'v1'));
    });
    expect(problemsOf(backup)).toMatch('undoes another undo');
  });

  it('may name a claim that the file does not have', () => {
    accepted(
      changed((data) => {
        data.ledger.push(undo('v', 'elsewhere'));
      }),
    );
  });
});

describe('a partial file', () => {
  it('passes with only some parts, and only those are in it', () => {
    const backup = accepted(partialFile());
    expect(backup.partial).toBe(true);
    expect(Object.keys(backup.data)).toEqual(['cards', 'ledger', 'vouchers', 'diningSpots']);
  });

  it('is checked as strictly as a whole one', () => {
    const file = partialFile();
    Object.assign(at(file.data.cards, 0), { cardNumber: '4111' });
    expect(problemsOf(file)).toMatch('Card 1 has a field this app doesn\'t know: "cardNumber"');
    expect(problemsOf(file)).not.toMatch('4111');
  });

  it('may change single settings', () => {
    const file = { ...partialFile(), data: { settings: { homeArea: 'Sampleton' } } };
    expect(accepted(file).data).toEqual({ settings: { homeArea: 'Sampleton' } });
  });

  it('has to say so', () => {
    const { partial: _, ...file } = partialFile();
    expect(problemsOf(file)).toMatch('is missing');
  });
});

it('keeps the example in the README readable, and the same as the one tested', () => {
  const readme = readFileSync('src/import/README.md', 'utf8');
  const example: unknown = JSON.parse(/```json\n([\s\S]*?)```/.exec(readme)?.[1] ?? 'null');
  expect(example).toEqual(partialFile());
  expect(accepted(example).partial).toBe(true);
});

it('takes every kind of period the app writes', () => {
  for (const periodKey of ['2030', 'CY2030', '2030-03', '2030-Q1', '2030-H2', 'ONCE']) {
    const file = changed((data) => {
      Object.assign(at(data.ledger, 2), { periodKey });
    });
    expect(accepted(file).partial).toBe(false);
  }
  const rolling = changed((data) => {
    Object.assign(at(data.ledger, 2), { periodKey: 'MY2028-02-29' });
  });
  expect(accepted(rolling).partial).toBe(false);
});
