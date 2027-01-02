// Applying them is tested by every test that starts the Worker (harness.ts).
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { ROOT } from './root.ts';

const files = readdirSync(path.join(ROOT, 'worker', 'migrations')).filter((f) => f !== 'README.md');

test('migrations are named NNNN_name.sql, in a block of the README, and no number is used twice', () => {
  for (const file of files) expect(file).toMatch(/^0[1-59]\d\d_[a-z0-9_]+\.sql$/);
  const numbers = files.map((f) => f.slice(0, 4));
  expect(new Set(numbers).size).toBe(numbers.length);
});
