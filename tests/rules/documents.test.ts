// What a document may hold: every field of every kind, with a value of the wrong type, form or size.
import { assertSucceeds } from '@firebase/rules-unit-testing';
import {
  FieldPath,
  deleteField,
  doc,
  getDoc,
  increment,
  setDoc,
  updateDoc,
} from 'firebase/firestore/lite';
import { describe, expect, it } from 'vitest';
import { MAX_ALIASES } from '../../src/shared/domain/index.ts';
import { HOME, denied, rulesTest } from './harness.ts';
import { SEARCH, SHARED, type Sample } from './samples.ts';

const { as, seed } = rulesTest();

const without = (data: Record<string, unknown>, ...keys: string[]) =>
  Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)));
const ALL: [string, Sample, string][] = [
  ...Object.entries(SHARED).map(
    ([kind, sample]) => [kind, sample, HOME + sample.at] as [string, Sample, string],
  ),
  ['dining searches', SEARCH, `users/uid-robin/diningHistory/${SEARCH.at}`],
];

describe.each(ALL)('%s', (_kind, { full, optional, bad }, at) => {
  it('may leave out only what is optional', async () => {
    const ref = doc(as('robin'), at);
    for (const key of Object.keys(full)) {
      await (optional.includes(key) ? assertSucceeds : denied)(setDoc(ref, without(full, key)));
    }
    if (optional.length < Object.keys(full).length) await denied(setDoc(ref, {}));
    await assertSucceeds(setDoc(ref, without(full, ...optional)));
  });

  it('refuses a field it does not know', async () => {
    await denied(setDoc(doc(as('robin'), at), { ...full, cardNumber: '0000' }));
  });

  it('refuses a wrong value in each field, new or changed', async () => {
    const ref = doc(as('robin'), at);
    expect(Object.keys(bad).toSorted()).toEqual(Object.keys(full).toSorted());
    const wrong = Object.entries(bad).flatMap(([key, values]) =>
      [...values, null, new Date(0)].map((value) => [key, value] as const),
    );
    for (const [key, value] of wrong) {
      await denied(setDoc(ref, { ...full, [key]: value }), `new ${key}: ${JSON.stringify(value)}`);
    }
    await seed({ [at]: full });
    for (const [key, value] of wrong) {
      await denied(updateDoc(ref, { [key]: value }), `changed ${key}: ${JSON.stringify(value)}`);
    }
    expect((await getDoc(ref)).data()).toEqual(full);
  });
});

describe('a name', () => {
  it('has to be a plain id', async () => {
    for (const kind of ['members', 'cards', 'vouchers', 'offers', 'diningSpots', 'enrollments']) {
      for (const id of ['a b', 'a.b', 'x'.repeat(101)]) {
        await denied(setDoc(doc(as('robin'), `${HOME}/${kind}/${id}`), SHARED[kind]?.full ?? {}));
      }
    }
    await denied(setDoc(doc(as('robin'), 'users/uid-robin/diningHistory/a b'), SEARCH.full));
  });
});

describe('a card', () => {
  const card = () => doc(as('robin'), `${HOME}/cards/card-1`);
  const full = SHARED.cards?.full ?? {};

  it('takes one-key edits of its maps, and increments', async () => {
    await seed({ [`${HOME}/cards/card-1`]: full });
    await assertSucceeds(
      updateDoc(
        card(),
        new FieldPath('capReached', 'groceries', '2030-Q2'),
        true,
        new FieldPath('rotatingCategories', '2030-Q1'),
        deleteField(),
        new FieldPath('activatedQuarters', '2030-Q3'),
        true,
        new FieldPath('spendByPeriod', '2030', 'cents'),
        increment(-130_000),
        // A counter nobody has used yet starts at zero.
        new FieldPath('spendByPeriod', '2031', 'cents'),
        increment(50),
        new FieldPath('signupBonus', 'spend', 'cents'),
        increment(5),
      ),
    );
    expect((await getDoc(card())).data()).toMatchObject({
      capReached: { groceries: { '2030-Q1': true, '2030-Q2': true } },
      rotatingCategories: {},
      activatedQuarters: { '2030-Q1': true, '2030-Q2': false, '2030-Q3': true },
      spendByPeriod: { '2030': { cents: -10_000 }, '2031': { cents: 50 } },
      signupBonus: { spend: { cents: 120_005 } },
    });
  });

  it('does not grow half a bonus when a purchase comes after the bonus was removed', async () => {
    await seed({ [`${HOME}/cards/card-1`]: without(full, 'signupBonus') });
    await denied(updateDoc(card(), { 'signupBonus.spend.cents': increment(5) }));
    await denied(updateDoc(card(), { 'signupBonus.completed': true }));
  });
});

describe('the learned phrases', () => {
  const all = () => doc(as('robin'), `${HOME}/aliases/all`);
  const entry = { categoryIds: ['dining'], lastUsedOn: '2030-03-10' };
  const phrases = (count: number, word: string) =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`${word} ${i}`, entry]));

  it('start with the first one, in any spelling a phrase can have', async () => {
    await assertSucceeds(setDoc(all(), { ai: { 'café 東京': entry } }, { merge: true }));
    await assertSucceeds(setDoc(all(), { member: { 'corner shop': entry } }, { merge: true }));
    expect((await getDoc(all())).data()).toEqual({
      ai: { 'café 東京': entry },
      member: { 'corner shop': entry },
    });
  });

  it('hold the limit over both maps, and take a new one in the write that drops an old one', async () => {
    await assertSucceeds(
      setDoc(all(), { ai: phrases(MAX_ALIASES - 100, 'a'), member: phrases(100, 'm') }),
    );
    await denied(setDoc(all(), { ai: { 'new one': entry } }, { merge: true }));
    await assertSucceeds(
      setDoc(all(), { ai: { 'new one': entry, 'a 7': deleteField() } }, { merge: true }),
    );
    await denied(setDoc(all(), { ai: phrases(MAX_ALIASES + 1, 'a') }));
  });

  it('count a phrase in both maps twice, until a save drops the one that is hidden', async () => {
    const ai = phrases(MAX_ALIASES - 1, 'a');
    await seed({ [`${HOME}/aliases/all`]: { ai, member: { 'a 0': entry } } });
    await denied(setDoc(all(), { ai: { 'new one': entry } }, { merge: true }));
    await assertSucceeds(
      setDoc(all(), { ai: { 'new one': entry, 'a 0': deleteField() } }, { merge: true }),
    );
  });
});
