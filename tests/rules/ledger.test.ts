// The ledger only grows, and each event is its author's own.
import { assertSucceeds } from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  increment,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore/lite';
import { describe, expect, it } from 'vitest';
import { voidIdOf } from '../../src/data/repository.ts';
import { AWAY, HOME, denied, rulesTest } from './harness.ts';
import { CLAIM, LEDGER_BAD, SHARED, VOID } from './samples.ts';

const { as, seed, admin } = rulesTest();

const { originalUpdatedBy: _, ...claim } = CLAIM;
const { originalUpdatedBy: __, ...undo } = VOID;
const VOID_ID = voidIdOf({ eventId: 'claim-1' });
const event = (id: string, person: 'robin' | 'jamie' | 'alex' = 'robin') =>
  doc(as(person), `${HOME}/ledger/${id}`);
const without = (data: object, key: string) =>
  Object.fromEntries(Object.entries(data).filter(([other]) => other !== key));

describe('a claim', () => {
  it('is written once, and never changed or deleted by anybody', async () => {
    await assertSucceeds(setDoc(event('claim-1'), claim));
    for (const person of ['robin', 'jamie'] as const) {
      const ref = event('claim-1', person);
      // Not even by the same words again: that is how a retry finds out that the first try arrived.
      await denied(setDoc(ref, { ...claim, updatedBy: person }));
      await denied(setDoc(ref, { amountCents: 1 }, { merge: true }));
      await denied(updateDoc(ref, { amountCents: 1 }));
      await denied(updateDoc(ref, { notes: deleteField() }));
      await denied(deleteDoc(ref));
    }
    expect((await getDoc(event('claim-1'))).data()).toEqual(claim);
  });

  it('carries its author, who is the caller', async () => {
    await denied(setDoc(event('claim-1'), { ...claim, updatedBy: 'jamie' }));
    await denied(setDoc(event('claim-1'), { ...claim, updatedBy: 'nobody-here' }));
    await denied(setDoc(event('claim-1'), { ...claim, updatedBy: 'uid-robin' }));
    await denied(setDoc(event('claim-1', 'jamie'), claim));
    await assertSucceeds(setDoc(event('claim-1', 'jamie'), { ...claim, updatedBy: 'jamie' }));
  });

  it('from a backup is its restorer’s, and can name the first author', async () => {
    await assertSucceeds(setDoc(event('claim-1'), CLAIM));
    // To name oneself, or to leave the real author out, is no way around it.
    await denied(setDoc(event('claim-2'), { ...CLAIM, originalUpdatedBy: 'robin' }));
    await denied(
      setDoc(event('claim-3'), { ...CLAIM, updatedBy: 'jamie', originalUpdatedBy: 'robin' }),
    );
  });

  it('may leave out only what is optional', async () => {
    const optional = ['memberId', 'spend', 'notes', 'externalUrl', 'originalUpdatedBy'];
    for (const key of Object.keys(CLAIM)) {
      const check = optional.includes(key) ? assertSucceeds : denied;
      await check(setDoc(event(`without-${key}`), without(CLAIM, key)));
    }
  });

  it('refuses a field it does not know, and those of a void', async () => {
    await denied(setDoc(event('claim-1'), { ...claim, other: 1 }));
    await denied(setDoc(event('claim-1'), { ...claim, voidsEventId: 'claim-2' }));
    await denied(setDoc(event('claim-1'), { ...claim, type: 'refund' }));
  });

  it('refuses a wrong value in each field', async () => {
    const checked = [...Object.keys(LEDGER_BAD), 'type', 'updatedBy'];
    expect(checked.toSorted()).toEqual(Object.keys(CLAIM).toSorted());
    for (const key of checked) {
      for (const value of [...(LEDGER_BAD[key] ?? []), null, new Date(0)]) {
        const attempt = setDoc(event('claim-1'), { ...CLAIM, [key]: value });
        await denied(attempt, `${key}: ${JSON.stringify(value)}`);
      }
    }
  });

  it.each(['2030', 'CY2030', '2030-12', '2030-Q4', '2030-H2', 'MY2030-03-02', 'ONCE'])(
    'takes the period %s',
    async (periodKey) => {
      await assertSucceeds(setDoc(event('claim-1'), { ...claim, periodKey }));
    },
  );

  it.each(['HTTPS://Example.com', 'https://example.com/a b', `http://${'x'.repeat(1_993)}`])(
    'takes a link that the app’s form takes: %.30s',
    async (externalUrl) => {
      await assertSucceeds(setDoc(event('claim-1'), { ...claim, externalUrl }));
    },
  );

  it('has a plain id that no void could have', async () => {
    for (const id of ['a b', 'a.b', 'x'.repeat(101), 'void-claim-1', 'void-']) {
      await denied(setDoc(event(id), claim));
    }
    await assertSucceeds(setDoc(event('x'.repeat(100)), claim));
    await assertSucceeds(setDoc(event('avoid-1'), claim));
  });
});

describe('a void', () => {
  it('cancels a claim once, whoever comes second', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim });
    await assertSucceeds(setDoc(event(VOID_ID, 'jamie'), { ...undo, updatedBy: 'jamie' }));
    await denied(setDoc(event(VOID_ID), undo));
    await denied(updateDoc(event(VOID_ID, 'jamie'), { voidsEventId: 'claim-2' }));
    await denied(deleteDoc(event(VOID_ID, 'jamie')));
  });

  it('carries its author, who is the caller', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim });
    await denied(setDoc(event(VOID_ID), { ...undo, updatedBy: 'jamie' }));
    await denied(setDoc(event(VOID_ID), { ...VOID, originalUpdatedBy: 'robin' }));
    await assertSucceeds(setDoc(event(VOID_ID), VOID));
  });

  it('has the id that follows from its claim', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim, [`${HOME}/ledger/claim-2`]: claim });
    for (const id of ['claim-1-void', 'void-claim-2', 'void-', 'another']) {
      await denied(setDoc(event(id), undo));
    }
  });

  it('needs a claim of this household', async () => {
    await denied(setDoc(event(VOID_ID), undo));
    await seed({ [`${AWAY}/ledger/claim-1`]: claim });
    await denied(setDoc(event(VOID_ID), undo));
  });

  it('cannot cancel a void', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim, [`${HOME}/ledger/${VOID_ID}`]: undo });
    await denied(setDoc(event(`void-${VOID_ID}`), { ...undo, voidsEventId: VOID_ID }));
  });

  it('copies what its claim is about, so that every query finds both or neither', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim });
    for (const change of [
      { cardInstanceId: 'card-2' },
      { benefitId: 'other-credit' },
      { memberId: 'robin' },
      { periodKey: '2030-04' },
      { claimedOn: '2030-03-03' },
    ]) {
      await denied(setDoc(event(VOID_ID), { ...undo, ...change }));
    }
    await denied(setDoc(event(VOID_ID), without(undo, 'memberId')));
    await seed({ [`${HOME}/ledger/claim-1`]: without(claim, 'memberId') });
    await denied(setDoc(event(VOID_ID), undo));
    await assertSucceeds(setDoc(event(VOID_ID), without(undo, 'memberId')));
  });

  it('refuses what only a claim has, and any other field', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim });
    for (const extra of [{ amountCents: 0 }, { notes: '' }, { spend: claim.spend }, { other: 1 }]) {
      await denied(setDoc(event(VOID_ID), { ...undo, ...extra }));
    }
    for (const key of Object.keys(undo)) await denied(setDoc(event(VOID_ID), without(undo, key)));
  });
});

describe('an event and its counters, in one write', () => {
  const card = () => doc(as('robin'), `${HOME}/cards/card-1`);
  const add = (cents: number) => ({
    'spendByPeriod.2030.cents': increment(cents),
    'signupBonus.spend.cents': increment(cents),
  });
  const counted = async () => {
    const { spendByPeriod, signupBonus } = (await getDoc(card())).data() ?? {};
    return [spendByPeriod?.['2030']?.cents, signupBonus?.spend?.cents];
  };
  const log = () =>
    writeBatch(as('robin')).set(event('claim-1'), claim).update(card(), add(1_250)).commit();
  const undoIt = (person: 'robin' | 'jamie') =>
    writeBatch(as(person))
      .set(event(VOID_ID, person), { ...undo, updatedBy: person })
      .update(doc(as(person), `${HOME}/cards/card-1`), add(-1_250))
      .commit();
  const start = () => seed({ [`${HOME}/cards/card-1`]: SHARED.cards?.full ?? {} });

  it('logs, and a retry of the same claim adds nothing', async () => {
    await start();
    await assertSucceeds(log());
    expect(await counted()).toEqual([121_250, 121_250]);
    await denied(log());
    expect(await counted()).toEqual([121_250, 121_250]);
  });

  it('undoes, and a second undo from another device subtracts nothing', async () => {
    await start();
    await log();
    await assertSucceeds(undoIt('robin'));
    await denied(undoIt('jamie'));
    await denied(undoIt('robin'));
    expect(await counted()).toEqual([120_000, 120_000]);
  });

  it('corrects: the void, the new claim and the counters together, or none of them', async () => {
    await start();
    await log();
    const correct = (id: string) =>
      writeBatch(as('robin'))
        .set(event(VOID_ID), undo)
        .set(event(id), { ...claim, amountCents: 900 })
        .update(card(), add(-350))
        .commit();
    await assertSucceeds(correct('claim-2'));
    await denied(correct('claim-3'));
    expect(await counted()).toEqual([120_900, 120_900]);
    expect((await getDoc(event('claim-3'))).exists()).toBe(false);
  });

  it('undoes without the card when that was deleted, which an update doesn’t tell apart from a refusal', async () => {
    await seed({ [`${HOME}/ledger/claim-1`]: claim });
    await denied(updateDoc(card(), add(-1_250)));
    await denied(undoIt('robin'));
    await assertSucceeds(setDoc(event(VOID_ID), undo));
  });

  it('logs nothing when the card lost its bonus meanwhile, so that the app can try without it', async () => {
    await start();
    await updateDoc(doc(admin(), `${HOME}/cards/card-1`), { signupBonus: deleteField() });
    await denied(log());
    expect((await getDoc(event('claim-1'))).exists()).toBe(false);
    await assertSucceeds(
      writeBatch(as('robin'))
        .set(event('claim-1'), claim)
        .update(card(), { 'spendByPeriod.2030.cents': increment(1_250) })
        .commit(),
    );
  });
});
