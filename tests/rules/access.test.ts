// Who gets in, on every path the rules open.
import { assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore/lite';
import { describe, expect, it } from 'vitest';
import { AWAY, HOME, OUTSIDERS, denied, rulesTest, type Person } from './harness.ts';
import { CLAIM, SEARCH, SHARED } from './samples.ts';

const { as, seed, admin } = rulesTest();

const { originalUpdatedBy: _, ...claim } = CLAIM;
/** Every path in a household: its document, and whether a member may list, replace and delete there. */
const PATHS = [
  ...Object.entries(SHARED).map(([kind, { at, full, deletable }]) => ({
    at,
    full,
    lists: kind !== 'settings' && kind !== 'aliases',
    updates: true,
    deletable,
  })),
  { at: '/ledger/claim-1', full: claim, lists: true, updates: false, deletable: false },
];
const parent = (path: string) => path.slice(0, path.lastIndexOf('/'));

describe('the allowlist', () => {
  it.each(['robin', 'jamie', 'alex'] as const)('shows %s their own entry', async (person) => {
    const entry = await assertSucceeds(getDoc(doc(as(person), `allowlist/${person}@example.com`)));
    expect(entry.data()).toMatchObject({ memberId: person });
  });

  it('tells a verified address without an entry that it has none, and nothing more', async () => {
    const own = await assertSucceeds(getDoc(doc(as('stranger'), 'allowlist/stranger@example.com')));
    expect(own.exists()).toBe(false);
    await denied(getDoc(doc(as('stranger'), 'allowlist/robin@example.com')));
  });

  it("refuses another person's entry, there or not, even in the same household", async () => {
    await denied(getDoc(doc(as('robin'), 'allowlist/jamie@example.com')));
    await denied(getDoc(doc(as('robin'), 'allowlist/alex@example.com')));
    await denied(getDoc(doc(as('robin'), 'allowlist/not-there@example.com')));
  });

  it.each(['nobody', 'unverified', 'unsaid', 'nameless'] as const)('refuses %s', async (person) => {
    await denied(getDoc(doc(as(person), 'allowlist/robin@example.com')));
  });

  it('reads an address in lower case only', async () => {
    await denied(getDoc(doc(as('jamie'), 'allowlist/Jamie@Example.COM')));
    await denied(getDoc(doc(as('misspelt'), 'allowlist/Casey@Example.com')));
  });

  it('is never listed', async () => {
    for (const person of ['robin', 'stranger', 'nobody'] as const) {
      const all = collection(as(person), 'allowlist');
      await denied(getDocs(all));
      await denied(getDocs(query(all, where('memberId', '==', 'robin'))));
    }
  });

  it('is never written by an app', async () => {
    const entry = { householdId: 'household-1', memberId: 'robin' };
    await denied(setDoc(doc(as('stranger'), 'allowlist/stranger@example.com'), entry));
    await denied(setDoc(doc(as('robin'), 'allowlist/robin@example.com'), entry));
    await denied(setDoc(doc(as('robin'), 'allowlist/new@example.com'), entry));
    await denied(deleteDoc(doc(as('robin'), 'allowlist/robin@example.com')));
  });
});

describe.each(PATHS)('a household path: $at', ({ at, full, lists, updates, deletable }) => {
  it('lets a member in', async () => {
    const ref = doc(as('robin'), HOME + at);
    await assertSucceeds(setDoc(ref, full));
    expect((await assertSucceeds(getDoc(ref))).data()).toEqual(full);
    // Jamie's account spells its address in capitals.
    expect((await assertSucceeds(getDoc(doc(as('jamie'), HOME + at)))).data()).toEqual(full);
    if (lists) {
      expect((await assertSucceeds(getDocs(collection(as('jamie'), HOME + parent(at))))).size).toBe(
        1,
      );
    }
    await (updates ? assertSucceeds : denied)(setDoc(ref, full));
    await (deletable ? assertSucceeds : denied)(deleteDoc(ref));
  });

  /** Every way in, one by one. */
  const expectShut = async (person: Person | 'nobody', path: string) => {
    const ref = doc(as(person), path);
    await denied(getDoc(ref), `${person} reads`);
    await denied(getDocs(collection(as(person), parent(path))), `${person} lists`);
    await denied(setDoc(ref, full), `${person} writes`);
    await denied(deleteDoc(ref), `${person} deletes`);
  };

  it('keeps every outsider out, whether the document is there or not', async () => {
    for (const person of OUTSIDERS) {
      await denied(setDoc(doc(as(person), HOME + at), full), `${person} creates`);
    }
    await seed({ [HOME + at]: full });
    for (const person of OUTSIDERS) await expectShut(person, HOME + at);
  });

  it('keeps one household from another, both ways', async () => {
    await seed({ [HOME + at]: full, [AWAY + at]: full });
    await expectShut('alex', HOME + at);
    await expectShut('robin', AWAY + at);
  });
});

describe('what no rule opens', () => {
  it('never lists households', async () => {
    await seed({ [HOME]: SHARED.settings?.full ?? {} });
    await denied(getDocs(collection(as('robin'), 'households')));
    await denied(
      getDocs(
        query(collection(as('robin'), 'households'), where('name', '==', 'Example household')),
      ),
    );
  });

  it('refuses a query over every collection of one name', async () => {
    for (const name of ['ledger', 'cards', 'preferences', 'diningHistory', 'allowlist']) {
      await denied(getDocs(collectionGroup(as('robin'), name)));
    }
  });

  it('refuses other collections, other names and anything below a document', async () => {
    for (const path of [
      'anything/doc',
      `${HOME}/anything/doc`,
      `${HOME}/aliases/other`,
      `${HOME}/cards/card-1/anything/doc`,
      `${HOME}/ledger/claim-1/anything/doc`,
      'allowlist/robin@example.com/anything/doc',
      'users/uid-robin',
      'users/uid-robin/anything/doc',
    ]) {
      await seed({ [path]: { there: true } });
      const ref = doc(as('robin'), path);
      await denied(getDoc(ref), `read ${path}`);
      await denied(setDoc(ref, { there: false }), `write ${path}`);
      await denied(deleteDoc(ref), `delete ${path}`);
    }
  });

  it('closes at once for someone whose entry is removed or moved', async () => {
    const ref = doc(as('robin'), `${HOME}/cards/card-1`);
    await seed({ [`${HOME}/cards/card-1`]: SHARED.cards?.full ?? {} });
    await assertSucceeds(getDoc(ref));
    await seed({
      'allowlist/robin@example.com': { householdId: 'household-2', memberId: 'robin' },
    });
    await denied(getDoc(ref));
    await deleteDoc(doc(admin(), 'allowlist/robin@example.com'));
    await denied(getDoc(ref));
  });
});

describe("one person's own", () => {
  const own = 'users/uid-robin/diningHistory';

  it('searches are open to their account alone', async () => {
    const ref = doc(as('robin'), `${own}/search-1`);
    await assertSucceeds(setDoc(ref, SEARCH.full));
    await assertSucceeds(setDoc(ref, SEARCH.full));
    await assertSucceeds(getDoc(ref));
    expect((await assertSucceeds(getDocs(collection(as('robin'), own)))).size).toBe(1);
    for (const person of ['jamie', 'alex', ...OUTSIDERS] as const) {
      const other = doc(as(person), `${own}/search-1`);
      await denied(getDoc(other), `${person} reads`);
      await denied(getDocs(collection(as(person), own)), `${person} lists`);
      await denied(setDoc(other, SEARCH.full), `${person} writes`);
      await denied(deleteDoc(other), `${person} deletes`);
    }
    await assertSucceeds(deleteDoc(ref));
  });

  it('an account on no allowlist can store nothing, even under its own name', async () => {
    for (const person of ['stranger', 'unverified', 'memberless', 'homeless'] as const) {
      const ref = doc(as(person), `users/uid-${person}/diningHistory/search-1`);
      await denied(setDoc(ref, SEARCH.full));
      await denied(getDoc(ref));
      await denied(deleteDoc(ref));
    }
  });

  it('preferences are read by the household and changed by their owner', async () => {
    const at = `${HOME}/preferences/jamie`;
    const full = SHARED.preferences?.full ?? {};
    await denied(setDoc(doc(as('robin'), at), full));
    await assertSucceeds(setDoc(doc(as('jamie'), at), full));
    await assertSucceeds(getDoc(doc(as('robin'), at)));
    await denied(setDoc(doc(as('robin'), at), full));
    await denied(deleteDoc(doc(as('robin'), at)));
    await denied(deleteDoc(doc(as('jamie'), at)));
  });
});
