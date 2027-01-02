// The real firestore.rules on the local emulator. `pnpm test:rules` starts it and sets FIRESTORE_EMULATOR_HOST.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { FirebaseError, deleteApp, initializeApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  doc,
  getFirestore,
  setDoc,
  setLogLevel,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore/lite';
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';

// The SDK logs every refusal, and here most attempts are meant to be refused.
setLogLevel('silent');

const PROJECT = 'demo-bena-tracker';
type EmulatorToken = NonNullable<Parameters<typeof connectFirestoreEmulator>[3]>['mockUserToken'];

export function startRulesEnvironment(): Promise<RulesTestEnvironment> {
  if (!process.env.FIRESTORE_EMULATOR_HOST)
    throw new Error('The Firestore emulator is not running: use `pnpm test:rules`.');
  return initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      rules: readFileSync(path.join(import.meta.dirname, '..', '..', 'firestore.rules'), 'utf8'),
    },
  });
}

/** The attempt fails because of a rule, and not for another reason, such as a bad path or a missing document. */
export async function denied(attempt: Promise<unknown>, label?: string): Promise<void> {
  const outcome: unknown = await attempt.then(
    () => 'allowed',
    (error: unknown) => (error instanceof FirebaseError ? error.code : error),
  );
  expect(outcome, label).toBe('permission-denied');
}

export const HOME = 'households/household-1';
export const AWAY = 'households/household-2';

// Made-up people. Robin and Jamie share a household; Alex has another.
const PEOPLE = {
  robin: { email: 'robin@example.com', email_verified: true },
  // An account may spell its address any way it likes.
  jamie: { email: 'Jamie@Example.COM', email_verified: true },
  alex: { email: 'alex@example.com', email_verified: true },
  /** Claims Robin's address, without having shown that it is theirs. */
  unverified: { email: 'robin@example.com', email_verified: false },
  /** The same, from a provider that says nothing about it. */
  unsaid: { email: 'robin@example.com' },
  /** On nobody's allowlist. */
  stranger: { email: 'stranger@example.com', email_verified: true },
  /** Signed in without an address, as with a phone number. */
  nameless: { email_verified: true },
  /** Has entries that were typed wrong in the console. */
  misspelt: { email: 'Casey@Example.com', email_verified: true },
  memberless: { email: 'drew@example.com', email_verified: true },
  blank: { email: 'eli@example.com', email_verified: true },
  homeless: { email: 'flynn@example.com', email_verified: true },
} as const;
export type Person = keyof typeof PEOPLE;

const ALLOWLIST: Record<string, DocumentData> = {
  'robin@example.com': { householdId: 'household-1', memberId: 'robin' },
  'jamie@example.com': { householdId: 'household-1', memberId: 'jamie' },
  'alex@example.com': { householdId: 'household-2', memberId: 'alex' },
  'Casey@Example.com': { householdId: 'household-1', memberId: 'casey' },
  'drew@example.com': { householdId: 'household-1' },
  'eli@example.com': { householdId: 'household-1', memberId: '' },
  'flynn@example.com': { memberId: 'flynn' },
};

/** Everybody that no household may let in. */
export const OUTSIDERS = [
  'nobody',
  'unverified',
  'unsaid',
  'stranger',
  'nameless',
  'misspelt',
  'memberless',
  'blank',
  'homeless',
] as const;

/** A client that sends one request per call and keeps nothing, which is much faster than the app's. */
function client(name: string, mockUserToken?: EmulatorToken): Firestore {
  const db = getFirestore(initializeApp({ projectId: PROJECT }, name));
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '').split(':');
  connectFirestoreEmulator(db, host ?? '', Number(port), mockUserToken ? { mockUserToken } : {});
  return db;
}

/** Starts each test of a file with the allowlist, an otherwise empty store, and everyone signed in. */
export function rulesTest() {
  let env: RulesTestEnvironment;
  let admin: Firestore;
  let stores: Record<Person | 'nobody', Firestore>;

  /** Writes documents past the rules, as the Firebase console does. */
  const seed = async (documents: Record<string, DocumentData>) => {
    await Promise.all(Object.entries(documents).map(([at, data]) => setDoc(doc(admin, at), data)));
  };

  beforeAll(async () => {
    env = await startRulesEnvironment();
    // The emulator's own name for someone the rules don't apply to.
    admin = client('admin', 'owner');
    const people = Object.entries(PEOPLE).map(([person, token]) => [
      person,
      client(person, { ...token, sub: `uid-${person}` }),
    ]);
    stores = { ...Object.fromEntries(people), nobody: client('nobody') };
  });
  beforeEach(async () => {
    await env.clearFirestore();
    await seed(
      Object.fromEntries(
        Object.entries(ALLOWLIST).map(([id, entry]) => [`allowlist/${id}`, entry]),
      ),
    );
  });
  afterAll(async () => {
    await Promise.all([admin, ...Object.values(stores)].map((db) => deleteApp(db.app)));
    await env?.cleanup();
  });

  return {
    seed,
    /** The store as this person's app sees it. */
    as: (person: Person | 'nobody') => stores[person],
    /** The same through the app's own client, which can listen. */
    live: (person: Person) => env.authenticatedContext(`uid-${person}`, PEOPLE[person]).firestore(),
    /** The store without rules. */
    admin: () => admin,
  };
}
