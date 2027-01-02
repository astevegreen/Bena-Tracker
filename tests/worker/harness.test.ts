// What the harness promises: every Worker has a migrated database that is its own, and a copy of the migrated state
// is never used for other migrations than the ones it was made from.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { startTestWorker, type TestWorker } from './harness.ts';
import { copyMigrated, type MigratedDatabase } from './migrated.ts';

async function tables(worker: TestWorker, sql: string): Promise<unknown[]> {
  const body = JSON.stringify({ sql, values: [] });
  const response = await worker.fetch('/api/test-sql', { method: 'POST', body });
  if (!response.ok) throw new Error(`This SQL failed: ${sql}`);
  return (await response.json()) as unknown[];
}

test('two Workers have every table, and neither sees what the other stores', async () => {
  const main = 'tests/worker/capture-entry.ts';
  const [one, other] = await Promise.all([startTestWorker({ main }), startTestWorker({ main })]);
  try {
    const insert = (id: string) =>
      `INSERT INTO captures (id, token_id, household_id, member_id, merchant, amount_cents, captured_at)
       VALUES ('${id}', 'token', 'home', 'ana', 'Shop', 100, '2030-01-01T00:00:00.000Z')`;
    const ids = 'SELECT id FROM captures';
    await tables(one, insert('in one'));
    expect(await tables(other, ids)).toEqual([]);
    await tables(other, insert('in the other'));
    expect(await tables(one, ids)).toEqual([{ id: 'in one' }]);
    expect(await tables(other, ids)).toEqual([{ id: 'in the other' }]);
  } finally {
    await Promise.all([one.stop(), other.stop()]);
  }
});

describe('the copy of the migrated state', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'bena-migrated-test-'));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const migrations = path.join(root, 'migrations');
  mkdirSync(migrations);
  const databases: MigratedDatabase[] = [
    { database_name: 'made-up', database_id: 'made-up', migrations_dir: migrations },
  ];
  const migration = (name: string, sql: string) => {
    writeFileSync(path.join(migrations, name), sql);
  };
  let applied = 0;
  /** Stands in for wrangler: the "database" is the text of the migrations it was made from. */
  const state = (to: string) => {
    const persist = path.join(root, to);
    copyMigrated(
      databases,
      persist,
      (into) => {
        applied += 1;
        const names = ['0001_a.sql', '0002_b.sql'];
        const texts = names.map((name) => {
          try {
            return readFileSync(path.join(migrations, name), 'utf8');
          } catch {
            return '';
          }
        });
        writeFileSync(path.join(into, 'db.sqlite'), texts.join(''));
      },
      root,
    );
    return readFileSync(path.join(persist, 'db.sqlite'), 'utf8');
  };

  test('is made once, and again for a changed or a new migration', () => {
    migration('0001_a.sql', 'one;');
    expect([state('first'), state('second'), applied]).toEqual(['one;', 'one;', 1]);
    migration('0001_a.sql', 'one changed;');
    expect([state('third'), applied]).toEqual(['one changed;', 2]);
    migration('0002_b.sql', 'two;');
    expect([state('fourth'), applied]).toEqual(['one changed;two;', 3]);
  });

  test('is not kept when applying fails', () => {
    migration('0001_a.sql', 'broken;');
    const failing = () => {
      copyMigrated(
        databases,
        path.join(root, 'failed'),
        () => {
          throw new Error('No such table');
        },
        root,
      );
    };
    expect(failing).toThrow('No such table');
    expect(failing).toThrow('No such table');
  });
});
