// The queries the app runs, and how much fits in one request.
import { assertSucceeds } from '@firebase/rules-unit-testing';
import { collection as liveCollection, onSnapshot } from 'firebase/firestore';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore/lite';
import { describe, expect, it } from 'vitest';
import { voidIdOf } from '../../src/data/repository.ts';
import { HOME, denied, rulesTest } from './harness.ts';
import { CLAIM, VOID } from './samples.ts';

const { as, live, seed } = rulesTest();
const { originalUpdatedBy: _, ...claim } = CLAIM;
const { originalUpdatedBy: __, ...undo } = VOID;
const LEDGER = `${HOME}/ledger`;

describe('the ledger queries', () => {
  const day = (operator: '>=' | '<=', date: string) => where('claimedOn', operator, date);
  const questions = {
    since: { ask: [day('>=', '2030-01-01')], found: ['new'] },
    between: { ask: [day('>=', '2029-01-01'), day('<=', '2029-12-31')], found: ['old'] },
    'of one benefit': {
      ask: [where('cardInstanceId', '==', 'card-2'), where('benefitId', '==', 'entry-fee')],
      found: ['rare'],
    },
    ordered: { ask: [orderBy('claimedOn')], found: ['rare', 'old', 'new'] },
    all: { ask: [], found: ['new', 'old', 'rare'] },
  };

  it.each(Object.entries(questions))('%s', async (_name, { ask, found }) => {
    await seed({
      [`${LEDGER}/new`]: claim,
      [`${LEDGER}/old`]: { ...claim, claimedOn: '2029-05-01' },
      [`${LEDGER}/rare`]: {
        ...claim,
        cardInstanceId: 'card-2',
        benefitId: 'entry-fee',
        claimedOn: '2026-05-01',
      },
    });
    const run = (person: 'robin' | 'jamie' | 'alex' | 'stranger' | 'nobody') =>
      getDocs(query(collection(as(person), LEDGER), ...ask));
    for (const person of ['robin', 'jamie'] as const) {
      const { docs } = await assertSucceeds(run(person));
      expect(docs.map((event) => event.id)).toEqual(found);
    }
    for (const person of ['alex', 'stranger', 'nobody'] as const) await denied(run(person), person);
  });

  it('can be listened to by the household alone', async () => {
    await seed({ [`${LEDGER}/new`]: claim });
    const listen = (person: 'robin' | 'alex' | 'stranger') =>
      new Promise<string[]>((resolve, reject) => {
        const stop = onSnapshot(
          liveCollection(live(person), LEDGER),
          ({ docs }) => {
            stop();
            resolve(docs.map((event) => event.id));
          },
          reject,
        );
      });
    expect(await listen('robin')).toEqual(['new']);
    await denied(listen('alex'));
    await denied(listen('stranger'));
  });
});

describe('one request', () => {
  const ids = (count: number) => Array.from({ length: count }, (_x, i) => `claim-${i + 1}`);
  const claims = (count: number) =>
    Object.fromEntries(ids(count).map((id) => [`${LEDGER}/${id}`, claim]));
  const undoAll = (count: number) => {
    const batch = writeBatch(as('robin'));
    for (const voidsEventId of ids(count)) {
      batch.set(doc(as('robin'), LEDGER, voidIdOf({ eventId: voidsEventId })), {
        ...undo,
        voidsEventId,
      });
    }
    return batch.commit();
  };
  const logAll = (count: number) => {
    const batch = writeBatch(as('robin'));
    for (const id of ids(count)) batch.set(doc(as('robin'), LEDGER, id), claim);
    return batch.commit();
  };

  // A void looks up its claim, and every write the caller's entry, which is looked up once. Firestore allows a
  // request 20 lookups. The layout document tells the adapter to stay at 10 documents.
  it('has room for the 10 documents a restore sends at a time, whatever they are', async () => {
    await assertSucceeds(logAll(10));
    await assertSucceeds(undoAll(10));
  });

  it('may hold a claim and its void together', async () => {
    await assertSucceeds(
      writeBatch(as('robin'))
        .set(doc(as('robin'), LEDGER, 'void-claim-1'), undo)
        .set(doc(as('robin'), LEDGER, 'claim-1'), claim)
        .commit(),
    );
  });

  it('has 20 lookups: 19 voids and the entry', async () => {
    await seed(claims(20));
    await denied(undoAll(20));
    await assertSucceeds(undoAll(19));
  });

  it('looks the entry up once for all its documents', async () => {
    await assertSucceeds(logAll(100));
  });

  it('is refused whole when one document is', async () => {
    const batch = writeBatch(as('robin'))
      .set(doc(as('robin'), LEDGER, 'claim-1'), claim)
      .set(doc(as('robin'), LEDGER, 'claim-2'), { ...claim, updatedBy: 'jamie' });
    await denied(batch.commit());
    expect((await getDocs(collection(as('robin'), LEDGER))).size).toBe(0);
  });
});
