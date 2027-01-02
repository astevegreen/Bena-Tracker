import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_CALENDAR_PREFERENCES, type HouseholdData } from '../../src/shared/domain/index.ts';
import type { Env } from '../../worker/env.ts';
import { decodeValue } from '../../worker/lib/firestore-rest.ts';
import { accessToken } from '../../worker/lib/service-account.ts';
import { type FakeGoogle, fakeGoogle } from './google.ts';
import { startTestWorker, type TestWorker } from './harness.ts';

let google: FakeGoogle;
let worker: TestWorker;
let bare: TestWorker;

beforeAll(async () => {
  google = await fakeGoogle();
  const main = 'tests/worker/lib-entry.ts';
  [worker, bare] = await Promise.all([
    startTestWorker({ main, vars: google.vars, outbound: google.outbound }),
    startTestWorker({ main }),
  ]);
});

beforeEach(() => {
  google.documents.clear();
  google.requests = [];
  google.queriedAt = [];
  google.breakOff = false;
  google.reads = 0;
  google.firestoreStatus = 200;
});

afterAll(async () => {
  await Promise.all([worker?.stop(), bare?.stop()]);
});

const call = async (name: string, args: unknown[] = [], on = worker) => {
  const response = await on.fetch(`/api/${name}`, { method: 'POST', body: JSON.stringify(args) });
  return { status: response.status, body: (await response.json()) as { result?: unknown } };
};

const claim = (day: number) => ({
  type: 'claim',
  cardInstanceId: 'card-1',
  benefitId: 'dining-credit',
  periodKey: '2030-01',
  claimedOn: `2030-01-0${day}`,
  amountCents: 1000 * day,
  status: 'claimed',
  spend: { cents: 2500, signupBonus: true, periodKeys: [] },
  updatedBy: 'ana',
  updatedAt: `2030-01-0${day}T12:00:00.000Z`,
});

const put = (path: string, data: Record<string, unknown>) => google.documents.set(path, data);

describe('a household', () => {
  test('is read whole, as the domain types have it', async () => {
    put('households/home', {
      name: 'Example home',
      timezone: 'America/New_York',
      feeWaived: false,
    });
    put('households/home/members/ana', { name: 'Ana', order: 1 });
    put('households/home/members/ben', { name: 'Ben', order: 2.5 });
    put('households/home/cards/card-1', {
      templateId: 'example/card',
      label: 'EXAMPLE 1',
      cardholderId: 'ana',
      carriedBy: ['ana', 'ben'],
      isAuthorizedUser: false,
      spendByPeriod: { '2030': { cents: -5 } },
      capReached: {},
    });
    for (const day of [1, 2, 3, 4, 5]) put(`households/home/ledger/event-${day}`, claim(day));
    put('households/home/aliases/all', {
      ai: { 'car rental': { categoryIds: ['car-rental'], lastUsedOn: '2030-01-02' } },
      member: { 'the corner shop': { categoryIds: ['groceries'], lastUsedOn: '2030-01-03' } },
    });
    put('households/home/preferences/ana', { push: { weeklyDigest: false } });
    // None of these is the household's.
    put('households/other', { name: 'Another' });
    put('households/other/members/eve', { name: 'Eve', order: 1 });
    put('households/home/members/ana/notes/x', { text: 'deeper' });

    const expected: HouseholdData = {
      settings: {
        id: 'home',
        name: 'Example home',
        timezone: 'America/New_York',
        feeWaived: false,
      },
      members: [
        { id: 'ana', name: 'Ana', order: 1 },
        { id: 'ben', name: 'Ben', order: 2.5 },
      ],
      cards: [
        {
          id: 'card-1',
          templateId: 'example/card',
          label: 'EXAMPLE 1',
          cardholderId: 'ana',
          carriedBy: ['ana', 'ben'],
          isAuthorizedUser: false,
          spendByPeriod: { '2030': { cents: -5 } },
          capReached: {},
        } as unknown as HouseholdData['cards'][number],
      ],
      ledger: [1, 2, 3, 4, 5].map(
        (day) => ({ eventId: `event-${day}`, ...claim(day) }) as HouseholdData['ledger'][number],
      ),
      vouchers: [],
      offers: [],
      diningSpots: [],
      enrollments: [],
      aliases: [
        {
          id: 'car rental',
          categoryIds: ['car-rental'],
          lastUsedOn: '2030-01-02',
          source: 'ai',
        },
        {
          id: 'the corner shop',
          categoryIds: ['groceries'],
          lastUsedOn: '2030-01-03',
          source: 'member',
        },
      ],
      preferences: [
        { id: 'ana', calendar: DEFAULT_CALENDAR_PREFERENCES, push: { weeklyDigest: false } },
      ],
    };
    expect((await call('readHousehold', ['home'])).body.result).toEqual(expected);

    // 1 for the settings, 10 for the other documents, 4 for empty collections: see readHousehold.
    expect(google.reads).toBe(1 + 10 + 4);
    // One request for the settings and one for each of nine collections, all of one moment.
    expect(google.requests.filter((url) => url.includes('firestore'))).toHaveLength(10);
    expect(google.queriedAt).toHaveLength(9);
    expect(new Set(google.queriedAt).size).toBe(1);
    expect(google.queriedAt[0]).toBeTruthy();
  });

  test('that nobody has set up is null, for one read', async () => {
    expect((await call('readHousehold', ['home'])).body.result).toBeNull();
    expect(google.reads).toBe(1);
  });
});

test("a member's word wins over the model's, and a broken entry is skipped", async () => {
  const entry = (categoryId: string) => ({ categoryIds: [categoryId], lastUsedOn: '2030-01-02' });
  put('households/home', { name: 'Example home' });
  put('households/home/aliases/all', {
    ai: { 'corner shop': entry('dining'), 'no day': { categoryIds: ['dining'] }, empty: null },
    member: { 'corner shop': entry('groceries'), 'no list': { lastUsedOn: '2030-01-02' } },
  });
  const { result } = (await call('readHousehold', ['home'])).body;
  expect((result as HouseholdData).aliases).toEqual([
    { id: 'corner shop', ...entry('groceries'), source: 'member' },
  ]);
});

test('a spend counter that makes no sense is left out, and half a statement is ignored', async () => {
  const statement = { asOf: '2030-03-01', setAt: '2030-03-02T18:00:00.000Z' };
  put('households/home', { name: 'Example home' });
  put('households/home/cards/one', {
    spendByPeriod: {
      '2024': { cents: -500 },
      '2025': { cents: 1200, ...statement },
      '2026': { cents: 1200, asOf: statement.asOf },
      '2027': { cents: 1200, setAt: statement.setAt },
      '2028': { cents: 12.5, ...statement },
      '2029': { cents: '1200' },
      '2030': { ...statement },
      '2031': null,
    },
  });
  put('households/home/cards/two', { nickname: 'No counters' });
  const { result } = (await call('readHousehold', ['home'])).body;
  expect((result as HouseholdData).cards).toEqual([
    {
      id: 'one',
      spendByPeriod: {
        '2024': { cents: -500 },
        '2025': { cents: 1200, ...statement },
        '2026': { cents: 1200 },
        '2027': { cents: 1200 },
      },
    },
    { id: 'two', nickname: 'No counters' },
  ]);
});

test('the households are those on the allowlist, each once', async () => {
  put('allowlist/ana@example.com', { householdId: 'home', memberId: 'ana' });
  put('allowlist/ben@example.com', { householdId: 'home', memberId: 'ben' });
  put('allowlist/eve@example.com', { householdId: 'attic', memberId: 'eve' });
  put('allowlist/typo@example.com', { householdId: 'a/b', memberId: 'x' });
  put('allowlist/empty@example.com', {});
  expect((await call('listHouseholds')).body.result).toEqual(['attic', 'home']);
  expect(google.reads).toBe(5);
});

test('the allowlist is read without addresses and without entries that are no use', async () => {
  put('allowlist/ana@example.com', { householdId: 'home', memberId: 'ana' });
  put('allowlist/eve@example.com', { householdId: 'attic', memberId: 'eve', note: 'Made up' });
  put('allowlist/typo@example.com', { householdId: 'a/b', memberId: 'x' });
  put('allowlist/empty@example.com', {});
  expect((await call('listAllowlist')).body.result).toEqual([
    { householdId: 'home', memberId: 'ana' },
    { householdId: 'attic', memberId: 'eve' },
  ]);
});

test('a refusal by Firestore is a plain 503, and the log does not say what was asked for', async () => {
  google.firestoreStatus = 403;
  const { status, body } = await call('readHousehold', ['a-secret-name']);
  expect(status).toBe(503);
  expect(JSON.stringify(body)).not.toContain('a-secret-name');
  expect(worker.logs()).toContain('Firestore answered 403');
  expect(worker.logs()).not.toContain('a-secret-name');
  expect(worker.logs()).not.toContain('@');
});

test('a household that Firestore sent only part of is an error, not a smaller household', async () => {
  put('households/home', { name: 'Example home' });
  for (const day of [1, 2]) put(`households/home/ledger/event-${day}`, claim(day));
  google.breakOff = true;
  expect((await call('readHousehold', ['home'])).status).toBe(503);
  expect(worker.logs()).not.toContain('event-1');
});

test('without secrets it says that it is not set up', async () => {
  for (const name of ['accessToken', 'listHouseholds', 'readHousehold'])
    expect(await call(name, ['home'], bare)).toMatchObject({
      status: 501,
      body: { error: { code: 'not_configured' } },
    });
});

describe('a service account key that is no key', () => {
  test.each([
    ['cut off', '{"client_email":"reader@example.com","private_key":"made-up-secr'],
    ['without a private key', '{"client_email":"made-up-secret"}'],
    ['null', 'null'],
    ['with a key of another kind', '{"client_email":"x","private_key":"made-up-secret"}'],
  ])('%s: not set up, and the log does not quote it', async (_what, key) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = { GOOGLE_SERVICE_ACCOUNT: key } as unknown as Env;
    await expect(accessToken(env)).rejects.toMatchObject({ code: 'not_configured' });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('made-up-secr');
    log.mockRestore();
  });
});

test.each([
  [{ nullValue: null }, null],
  [{ booleanValue: false }, false],
  [{ integerValue: '-9007199254740991' }, -9007199254740991],
  [{ doubleValue: 0.5 }, 0.5],
  [{ doubleValue: 'Infinity' }, Infinity],
  [{ stringValue: '' }, ''],
  [{ timestampValue: '2030-01-02T03:04:05.678901Z' }, '2030-01-02T03:04:05.678Z'],
  [{ timestampValue: '2030-01-02T03:04:05Z' }, '2030-01-02T03:04:05.000Z'],
  [{ arrayValue: {} }, []],
  [{ arrayValue: { values: [{ integerValue: '1' }, { mapValue: {} }] } }, [1, {}]],
  [{ mapValue: { fields: { a: { mapValue: { fields: {} } } } } }, { a: {} }],
])('Firestore writes %j for %j', (wire, value) => {
  expect(decodeValue(wire)).toEqual(value);
});

test('a kind of value the app never stores is an error, not a guess', () => {
  expect(() => decodeValue({ bytesValue: 'AAAA' })).toThrow('unknown type (bytesValue)');
  expect(() => decodeValue({})).toThrow('unknown type');
});
