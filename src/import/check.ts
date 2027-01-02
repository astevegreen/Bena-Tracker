// Reads and checks a backup file. The file is untrusted: size, names of keys, shape, ids and the references inside
// it are all checked before anything may be restored. Problems say where to look, and never repeat a value, and
// nothing here logs anything.
import type { z } from 'zod';
import {
  DEFAULT_CALENDAR_PREFERENCES,
  DEFAULT_PUSH_PREFERENCES,
  type HouseholdData,
  type HouseholdSettings,
  type IsoInstant,
  type LedgerEvent,
} from '../shared/domain/index.ts';
import { voidIdOf } from '../data/repository.ts';
import { migrateBackup, type BackupFile } from './migrate.ts';
import { envelope, fullData, partialData } from './schema.ts';

/** Years of one household's records fit many times over. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

const MAX_PROBLEMS = 8;

/** A file that passed every check. */
export type CheckedBackup = { exportedAt: IsoInstant } & (
  | { partial: false; data: HouseholdData }
  // Only the parts the file named.
  | {
      partial: true;
      data: Partial<Omit<HouseholdData, 'settings'>> & { settings?: Partial<HouseholdSettings> };
    }
);

export type CheckResult = { ok: true; backup: CheckedBackup } | { ok: false; problems: string[] };

const failed = (...problems: string[]): CheckResult => ({ ok: false, problems });

export async function readBackupFile(file: Blob): Promise<CheckResult> {
  // Before reading it: a huge file would freeze the phone.
  if (file.size > MAX_BACKUP_BYTES) {
    return failed(
      `This file is larger than ${MAX_BACKUP_BYTES / 1024 / 1024} MB, too large to be a backup.`,
    );
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return failed('This file couldn’t be read. Pick it again.');
  }
  return readBackupText(text);
}

export function readBackupText(text: string): CheckResult {
  let value: unknown;
  try {
    // A spreadsheet or an editor may have put a byte order mark in front.
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return failed('This file isn’t valid JSON: it may be cut off, or not a backup at all.');
  }
  return checkBackup(value);
}

/** For a backup that is already parsed, such as a weekly snapshot. */
export function checkBackup(value: unknown): CheckResult {
  if (!isRecord(value)) return failed('This isn’t a Bena-Tracker backup file.');
  const unsafe = findUnsafe(value);
  if (unsafe) return failed(unsafe);

  const migrated = migrateBackup(value);
  if (!migrated.ok) return failed(migrated.problem);
  return checkShape(migrated.file);
}

function checkShape(file: BackupFile): CheckResult {
  const outer = envelope.safeParse(file);
  if (!outer.success) return { ok: false, problems: describe(outer.error, []) };
  const partial = outer.data.partial === true;
  const parsed = (partial ? partialData : fullData).safeParse(file.data);
  if (!parsed.success) return { ok: false, problems: describe(parsed.error, ['data']) };

  // The file's own objects, not the parser's copies: the schemas change nothing, so they are the same records.
  const data = file.data as Partial<HouseholdData>;
  const problems = crossCheck(data);
  if (problems.length > 0) return { ok: false, problems: capped(problems) };

  const { exportedAt } = outer.data;
  return {
    ok: true,
    backup: { exportedAt, partial, data: normalized(data) } as CheckedBackup,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Keys that could change how objects behave, and nesting deep enough to break the code that walks it. */
function findUnsafe(root: unknown): string | null {
  const stack: [unknown, number][] = [[root, 0]];
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [value, depth] = next;
    if (typeof value !== 'object' || value === null) continue;
    if (depth > 12) return 'This file is nested far deeper than a backup is.';
    for (const [key, inner] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return `This file holds a field named "${key}", which a backup never has. Don’t restore it.`;
      }
      stack.push([inner, depth + 1]);
    }
  }
  return null;
}

// Naming where a problem is

const NAMES: Record<string, string> = {
  settings: 'Household settings',
  members: 'Person',
  cards: 'Card',
  ledger: 'Log entry',
  vouchers: 'Voucher',
  offers: 'Offer',
  diningSpots: 'Restaurant',
  enrollments: 'Enrollment',
  aliases: 'Learned phrase',
  preferences: 'Personal settings',
};

function place(path: readonly PropertyKey[]): string {
  const [data, part, ...rest] = path;
  if (data !== 'data') return path.length ? `"${path.map(String).join('.')}"` : 'The file';
  if (typeof part !== 'string') return '"data"';
  // A whole part goes by its name in the file, one record by what it is.
  let where = part === 'settings' ? 'Household settings' : `"${part}"`;
  // People count from 1.
  if (typeof rest[0] === 'number') where = `${NAMES[part]} ${(rest.shift() as number) + 1}`;
  return rest.length ? `${where}, "${rest.map(String).join('.').slice(0, 80)}"` : where;
}

function describe(error: z.ZodError, prefix: PropertyKey[]): string[] {
  return capped(
    error.issues.map((issue) => {
      const message =
        issue.code === 'invalid_key'
          ? (issue.issues[0]?.message ?? 'has a bad name')
          : issue.message;
      return `${place([...prefix, ...issue.path])} ${message}.`;
    }),
  );
}

function capped(problems: string[]): string[] {
  if (problems.length <= MAX_PROBLEMS) return problems;
  return [
    ...problems.slice(0, MAX_PROBLEMS),
    `… and ${problems.length - MAX_PROBLEMS} more problems.`,
  ];
}

// Between the records

/** What the fields of one record can't tell: repeated ids, and an undo that doesn't match its claim. */
function crossCheck(data: Partial<HouseholdData>): string[] {
  const problems: string[] = [];
  const repeated = <T>(
    part: string,
    items: readonly T[] | undefined,
    idOf: (item: T) => string,
  ) => {
    const seen = new Map<string, number>();
    items?.forEach((item, index) => {
      const first = seen.get(idOf(item));
      if (first === undefined) seen.set(idOf(item), index);
      else {
        problems.push(
          `${NAMES[part]} ${index + 1} has the same id as ${NAMES[part]?.toLowerCase()} ${first + 1}.`,
        );
      }
    });
  };
  const byId = (item: { id: string }) => item.id;
  repeated('members', data.members, byId);
  repeated('cards', data.cards, byId);
  repeated('ledger', data.ledger, (event) => event.eventId);
  repeated('vouchers', data.vouchers, byId);
  repeated('offers', data.offers, byId);
  repeated('diningSpots', data.diningSpots, byId);
  repeated('enrollments', data.enrollments, byId);
  repeated('aliases', data.aliases, byId);
  repeated('preferences', data.preferences, byId);

  const events = new Map((data.ledger ?? []).map((event) => [event.eventId, event]));
  data.ledger?.forEach((event, index) => {
    const where = `Log entry ${index + 1}`;
    if (event.type === 'claim') {
      if (event.eventId.startsWith('void-')) {
        problems.push(`${where} is a claim, so its id can’t start with "void-".`);
      }
      return;
    }
    const undone = events.get(event.voidsEventId);
    if (undone?.type === 'void') problems.push(`${where} undoes another undo.`);
    else if (undone && !sameTarget(undone, event)) {
      problems.push(`${where} doesn’t match the claim it undoes.`);
    }
  });
  return problems;
}

/** An undo copies these from its claim. */
export const sameTarget = (a: LedgerEvent, b: LedgerEvent): boolean =>
  a.cardInstanceId === b.cardInstanceId &&
  a.benefitId === b.benefitId &&
  a.memberId === b.memberId &&
  a.periodKey === b.periodKey &&
  a.claimedOn === b.claimedOn;

/** The same records in the form the database takes. */
function normalized(data: Partial<HouseholdData>): Partial<HouseholdData> {
  return {
    ...data,
    ...(data.ledger && { ledger: withOwnVoidIds(data.ledger) }),
    ...(data.preferences && {
      preferences: data.preferences.map((preferences) => ({
        ...preferences,
        calendar: preferences.calendar ?? DEFAULT_CALENDAR_PREFERENCES,
        push: preferences.push ?? DEFAULT_PUSH_PREFERENCES,
      })),
    }),
  };
}

/** A claim has one undo, and its id follows from the claim's (docs/firestore-layout.md, "Restoring a backup"). */
function withOwnVoidIds(ledger: readonly LedgerEvent[]): LedgerEvent[] {
  const undone = new Set<string>();
  return ledger.flatMap((event): LedgerEvent[] => {
    if (event.type === 'claim') return [event];
    if (undone.has(event.voidsEventId)) return [];
    undone.add(event.voidsEventId);
    return [{ ...event, eventId: voidIdOf({ eventId: event.voidsEventId }) }];
  });
}
