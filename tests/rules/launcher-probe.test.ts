// Not about the rules: with-emulator.test.ts runs this file through `pnpm test:rules` to see what the launcher makes
// of a passing, a failing and a hanging test, and of none. Otherwise all three are skipped.
import { writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const wanted = process.env.LAUNCHER_PROBE;

test.runIf(wanted === 'pass')('passes', () => {
  expect(process.env.FIRESTORE_EMULATOR_HOST).toBeDefined();
});

test.runIf(wanted === 'fail')('fails on purpose', () => {
  expect('a rules test').toBe('failed');
});

test.runIf(wanted === 'hang')(
  'never ends',
  () => {
    writeFileSync(process.env.LAUNCHER_PROBE_FILE ?? '', 'running');
    return new Promise(() => {});
  },
  120_000,
);
