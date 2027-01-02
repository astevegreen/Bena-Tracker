import { expect, it } from 'vitest';
import { migrateBackup, type Migration } from '../../src/import/migrate.ts';

// There is one version so far, so the path is proven with made-up steps.
const steps: Record<number, Migration> = {
  1: ({ old, ...file }) => ({ ...file, renamed: old }),
  2: (file) => ({ ...file, added: true }),
};

it('takes an old file through each step in turn', () => {
  expect(migrateBackup({ schemaVersion: 1, old: 'kept' }, 3, steps)).toEqual({
    ok: true,
    file: { schemaVersion: 3, renamed: 'kept', added: true },
  });
  expect(migrateBackup({ schemaVersion: 2 }, 3, steps)).toEqual({
    ok: true,
    file: { schemaVersion: 3, added: true },
  });
});

it('leaves a file of the current version as it is', () => {
  const file = { schemaVersion: 1, data: {} };
  expect(migrateBackup(file)).toEqual({ ok: true, file });
});

it.each([undefined, '1', 0, 1.5])('refuses the version %j', (schemaVersion) => {
  expect(migrateBackup({ schemaVersion })).toEqual({
    ok: false,
    problem: expect.stringContaining('no version number'),
  });
});

it('says so when a file is newer than the app, or no step leads from it', () => {
  expect(migrateBackup({ schemaVersion: 4 }, 3, steps)).toMatchObject({
    problem: expect.stringContaining('newer version'),
  });
  expect(migrateBackup({ schemaVersion: 1 }, 2, {})).toMatchObject({
    problem: expect.stringContaining('no longer read version 1'),
  });
});

it('says a file is damaged when a step fails on it', () => {
  const failing: Record<number, Migration> = {
    1: () => {
      throw new TypeError('no such field');
    },
  };
  expect(migrateBackup({ schemaVersion: 1 }, 2, failing)).toMatchObject({
    ok: false,
    problem: expect.stringContaining('damaged'),
  });
});
