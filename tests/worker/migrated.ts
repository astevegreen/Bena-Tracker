// Applying the migrations takes a wrangler process of its own, which costs more than starting the Worker. So it
// happens once: the migrated state is kept in the temp folder, and every Worker gets a copy of it. The folder's name
// is a hash of everything that went into it, so a new or changed migration never meets an old copy.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './root.ts';

const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

/** Applies one database's migrations into `persist`, as `wrangler d1 migrations apply` does. */
export function migrate(config: string, persist: string, database: string): void {
  const args = ['d1', 'migrations', 'apply', database, '--local', '--config', config];
  execFileSync(process.execPath, [WRANGLER, ...args, '--persist-to', persist], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  });
}

/** A database as the wrangler config names it, with the migrations folder as a full path. */
export interface MigratedDatabase {
  database_name: string;
  database_id: string;
  migrations_dir: string;
  [key: string]: unknown;
}

/** Changes whenever the migrated state could. */
export function migrationsKey(databases: MigratedDatabase[]): string {
  const hash = createHash('sha256');
  const add = (value: string | Buffer) => hash.update(`${value.length}:`).update(value);
  const wrangler = createRequire(import.meta.url)('wrangler/package.json') as { version: string };
  add(wrangler.version);
  // How it is applied: `migrate` is in this file.
  add(readFileSync(import.meta.filename));
  for (const { migrations_dir, ...database } of databases) {
    // Not the folder's own path: two checkouts with the same files can share a copy.
    add(JSON.stringify(database));
    for (const name of readdirSync(migrations_dir, { recursive: true, encoding: 'utf8' }).sort()) {
      const file = path.join(migrations_dir, name);
      if (!statSync(file).isFile()) continue;
      add(name);
      add(readFileSync(file));
    }
  }
  // Short: Windows stops at 260 characters, and the database's own file, deep under this folder, has a long name.
  return hash.digest('hex').slice(0, 12);
}

/**
 * Puts migrated state at `persist`, which must not exist yet. `apply` migrates into the folder it is given, and runs
 * only when no copy for these databases is there.
 */
export function copyMigrated(
  databases: MigratedDatabase[],
  persist: string,
  apply: (into: string) => void,
  cache: string = os.tmpdir(),
): void {
  const key = migrationsKey(databases);
  const ready = path.join(cache, `bena-migrated-${key}`);
  if (hasDatabase(ready)) {
    cpSync(ready, persist, { recursive: true });
    return;
  }
  // Built aside and renamed into place, so no one ever copies a half-migrated one.
  const building = mkdtempSync(`${ready}-`);
  try {
    apply(building);
    // One without a database is what is left when something cleans the temp folder.
    if (existsSync(ready) && !hasDatabase(ready)) remove(ready);
    try {
      // A migration edited while it was applied would be kept under the name of the old one.
      if (migrationsKey(databases) === key) renameSync(building, ready);
    } catch {
      // Another test file got there first, or Windows still holds a file: the copy comes from our own.
    }
    cpSync(existsSync(building) ? building : ready, persist, { recursive: true });
  } finally {
    remove(building);
  }
}

const hasDatabase = (dir: string) =>
  existsSync(dir) &&
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).some((name) => name.endsWith('.sqlite'));

const remove = (dir: string) => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};
