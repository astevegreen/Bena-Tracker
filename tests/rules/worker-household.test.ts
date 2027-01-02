// The Worker's household reader against the real Firestore emulator, since its other tests use a stand-in.
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { fakeGoogle } from '../worker/google.ts';
import { startTestWorker, type TestWorker } from '../worker/harness.ts';
import { startRulesEnvironment } from './harness.ts';

/** More than the 300 that Firestore's list method sends at once. */
const EVENTS = 320;

let env: RulesTestEnvironment;
let worker: TestWorker;

const event = (n: number) => ({
  type: 'claim',
  cardInstanceId: 'card-1',
  benefitId: 'example-credit',
  periodKey: '2030-01',
  claimedOn: '2030-01-02',
  amountCents: n,
  status: 'claimed',
  updatedBy: 'ana',
  updatedAt: '2030-01-02T12:00:00.000Z',
});
const eventId = (n: number) => `event-${String(n).padStart(3, '0')}`;

beforeAll(async () => {
  env = await startRulesEnvironment();
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (admin) => {
    const db = admin.firestore();
    const batch = writeBatch(db);
    const home = 'households/home';
    batch.set(doc(db, 'allowlist/ana@example.com'), { householdId: 'home', memberId: 'ana' });
    batch.set(doc(db, home), { name: 'Example', timezone: 'America/New_York', feeWaived: true });
    batch.set(doc(db, `${home}/members/ana`), { name: 'Ana', order: 1 });
    batch.set(doc(db, `${home}/cards/card-1`), {
      label: 'EXAMPLE 1',
      carriedBy: [],
      spendByPeriod: { '2030': { cents: 12 } },
    });
    for (let n = 0; n < EVENTS; n++) batch.set(doc(db, `${home}/ledger/${eventId(n)}`), event(n));
    await batch.commit();
  });

  const google = await fakeGoogle('demo-bena-tracker');
  worker = await startTestWorker({
    main: 'tests/worker/lib-entry.ts',
    vars: google.vars,
    outbound: async (request) => {
      if (!request.url.startsWith('https://firestore.googleapis.com/'))
        return await google.outbound(request);
      const url = new URL(request.url);
      url.protocol = 'http:';
      url.host = process.env.FIRESTORE_EMULATOR_HOST ?? '';
      return await fetch(url, {
        method: request.method,
        // The emulator's word for an account that the rules don't bind.
        headers: { authorization: 'Bearer owner' },
        body: await request.text(),
      });
    },
  });
});

afterAll(async () => {
  await worker?.stop();
  await env?.cleanup();
});

const call = async (name: string, ...args: unknown[]) => {
  const response = await worker.fetch(`/api/${name}`, {
    method: 'POST',
    body: JSON.stringify(args),
  });
  return ((await response.json()) as { result?: unknown }).result;
};

test('a household with hundreds of events is read whole', async () => {
  const household = await call('readHousehold', 'home');
  expect(household).toMatchObject({
    settings: { id: 'home', name: 'Example', timezone: 'America/New_York', feeWaived: true },
    members: [{ id: 'ana', name: 'Ana', order: 1 }],
    cards: [{ id: 'card-1', carriedBy: [], spendByPeriod: { '2030': { cents: 12 } } }],
    vouchers: [],
    aliases: [],
  });
  const { ledger } = household as { ledger: unknown[] };
  expect(ledger).toEqual(
    Array.from({ length: EVENTS }, (_, n) => ({ eventId: eventId(n), ...event(n) })),
  );
});

test('the allowlist names the households, and one that is not set up is null', async () => {
  expect(await call('listHouseholds')).toEqual(['home']);
  expect(await call('readHousehold', 'attic')).toBeNull();
});
