// The real firestore.rules on the local emulator. `pnpm test:rules` starts it and sets FIRESTORE_EMULATOR_HOST.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

export function startRulesEnvironment(): Promise<RulesTestEnvironment> {
  if (!process.env.FIRESTORE_EMULATOR_HOST)
    throw new Error('The Firestore emulator is not running: use `pnpm test:rules`.');
  return initializeTestEnvironment({
    projectId: 'demo-bena-tracker',
    firestore: {
      rules: readFileSync(path.join(import.meta.dirname, '..', '..', 'firestore.rules'), 'utf8'),
    },
  });
}
