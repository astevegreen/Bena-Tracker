// What the harness promises: every Worker has a migrated database that is its own, and a copy of the migrated state
// is never used for other migrations than the ones it was made from.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startTestWorker, type TestWorker } from './harness.ts';
import { copyMigrated, type MigratedDatabase, migrationsKey } from './migrated.ts';

async function tables(worker: TestWorker, sql: string): Promise<unknown[]> {
  const body = JSON.stringify({ sql, values: [] });
  const response = await worker.fetch('/api/test-sql', { method: 'POST', body });
  if (!response.ok) throw new Error(`This SQL failed: ${sql}`);
  return (await response.json()) as unknown[];
}

describe('two Workers', () => {
  const main = 'tests/worker/capture-entry.ts';
  let one: TestWorker;
  let other: TestWorker;
  // Starting them is setup, which takes seconds on a busy computer.
  beforeAll(async () => {
    [one, other] = await Promise.all([startTestWorker({ main }), startTestWorker({ main })]);
  });
  afterAll(async () => {
    await Promise.all([one?.stop(), other?.stop()]);
  });

  test('have a migrated database each, and neither sees what the other stores', async () => {
    const insert = (id: string) =>
      `INSERT INTO captures (id, token_id, household_id, member_id, merchant, amount_cents, captured_at)
       VALUES ('${id}', 'token', 'home', 'ana', 'Shop', 100, '2030-01-01T00:00:00.000Z')`;
    const ids = 'SELECT id FROM captures';
    await tables(one, insert('in one'));
    expect(await tables(other, ids)).toEqual([]);
    await tables(other, insert('in the other'));
    expect(await tables(one, ids)).toEqual([{ id: 'in one' }]);
    expect(await tables(other, ids)).toEqual([{ id: 'in the other' }]);
  });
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

  const kept = (cache: string) => path.join(cache, `bena-migrated-${migrationsKey(databases)}`);
  /** A cache of its own for one test. */
  const emptyCache = (name: string) => {
    const dir = path.join(root, name);
    mkdirSync(dir);
    return dir;
  };
  /** One copy through that cache. `during` runs once the database is written, and may throw. */
  const copy = (cache: string, to: string, text: string, during?: () => void) => {
    const persist = path.join(root, to);
    copyMigrated(
      databases,
      persist,
      (into) => {
        writeFileSync(path.join(into, 'db.sqlite'), text);
        during?.();
      },
      cache,
    );
    return readFileSync(path.join(persist, 'db.sqlite'), 'utf8');
  };

  test('is not kept when applying fails half way', () => {
    const cache = emptyCache('half');
    const failing = () =>
      copy(cache, 'failed', 'half', () => {
        throw new Error('No such table');
      });
    expect(failing).toThrow('No such table');
    expect(readdirSync(cache)).toEqual([]);
    expect(copy(cache, 'whole', 'whole')).toBe('whole');
  });

  test('comes from whoever finished first when two make it at once', () => {
    const cache = emptyCache('race');
    // The other one starts and finishes while this one is still applying.
    const late = copy(cache, 'late', 'late', () => {
      expect(copy(cache, 'early', 'early')).toBe('early');
    });
    expect(late).toBe('late');
    expect(readdirSync(cache)).toEqual([path.basename(kept(cache))]);
    expect(copy(cache, 'next', 'unused')).toBe('early');
  });

  test('is made again when a temp cleaner has left only the folder', () => {
    const cache = emptyCache('cleaned');
    mkdirSync(kept(cache));
    expect(copy(cache, 'again', 'again')).toBe('again');
    expect(copy(cache, 'reused', 'unused')).toBe('again');
  });

  test('is not kept under the old name when a migration changes while it is applied', () => {
    const cache = emptyCache('edited');
    const before = kept(cache);
    copy(cache, 'moving', 'old', () => {
      migration('0001_a.sql', 'edited meanwhile;');
    });
    expect(existsSync(before)).toBe(false);
  });
});
