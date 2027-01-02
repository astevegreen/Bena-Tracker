// The one place that brings an older file up to today's shape, one version at a time. Raising `SCHEMA_VERSION`
// means adding the step from the version before it here.
import { SCHEMA_VERSION } from '../shared/domain/index.ts';

export type BackupFile = Record<string, unknown>;

/** Turns a file of one version into the next. It gets a file nothing has checked yet, and may throw. */
export type Migration = (file: BackupFile) => BackupFile;

/** `MIGRATIONS[n]` reads version n and writes version n + 1. There is only version 1 so far. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export type Migrated = { ok: true; file: BackupFile } | { ok: false; problem: string };

const NOT_A_BACKUP =
  'This isn’t a Bena-Tracker backup: it has no version number ("schemaVersion").';

export function migrateBackup(
  file: BackupFile,
  current: number = SCHEMA_VERSION,
  steps: Readonly<Record<number, Migration>> = MIGRATIONS,
): Migrated {
  const version = file.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, problem: NOT_A_BACKUP };
  }
  if (version > current) {
    return {
      ok: false,
      problem:
        'This file comes from a newer version of the app. Reload the app to get the latest version, then try again.',
    };
  }
  let next = file;
  for (let from = version; from < current; from++) {
    const step = steps[from];
    if (!step) {
      return { ok: false, problem: `This app can no longer read version ${from} files.` };
    }
    try {
      next = { ...step(next), schemaVersion: from + 1 };
    } catch {
      return { ok: false, problem: `This version ${version} file is damaged and can’t be read.` };
    }
  }
  return { ok: true, file: next };
}
