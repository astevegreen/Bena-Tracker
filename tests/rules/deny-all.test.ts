import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startRulesEnvironment } from './harness.ts';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await startRulesEnvironment();
  await env.clearFirestore();
});

afterAll(async () => {
  await env?.cleanup();
});

test('nobody reads or writes a path that no rule opens, signed in or not', async () => {
  const path = 'not-opened/doc';
  await env.withSecurityRulesDisabled(async (admin) => {
    await assertSucceeds(setDoc(doc(admin.firestore(), path), { there: true }));
  });
  const visitors = [
    env.unauthenticatedContext(),
    env.authenticatedContext('uid-1', { email: 'avery@example.com', email_verified: true }),
  ];
  for (const visitor of visitors) {
    const ref = doc(visitor.firestore(), path);
    const error: unknown = await assertFails(getDoc(ref));
    expect(error).toMatchObject({ code: 'permission-denied' });
    await assertFails(setDoc(ref, { there: false }));
  }
});
