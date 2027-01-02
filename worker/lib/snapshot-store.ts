// The weekly snapshots in D1. Every query names the household, so nothing here can reach another one's.
import { base64url } from 'jose';
import type { SnapshotInfo } from '../../src/shared/api/index.ts';
import type { HouseholdId, IsoDate } from '../../src/shared/domain/index.ts';
import { SnapshotDamagedError } from '../../src/shared/snapshot/index.ts';

/**
 * D1 refuses a row of more than 2,000,000 bytes. Base64 makes a part a third longer, so this is a row of 1.3 MB.
 * A household with years of events fits in one part many times over.
 */
export const MAX_PART_BYTES = 1_000_000;

export interface StoredSnapshot extends SnapshotInfo {
  /** The household's snapshot day that it is for. */
  week: IsoDate;
}

/** Newest first. */
export async function listSnapshots(
  db: D1Database,
  householdId: HouseholdId,
): Promise<StoredSnapshot[]> {
  const { results } = await db
    .prepare(
      `SELECT id, week, taken_at AS takenAt, bytes FROM snapshots
       WHERE household_id = ? ORDER BY taken_at DESC, id DESC`,
    )
    .bind(householdId)
    .all<StoredSnapshot>();
  return results;
}

/**
 * Stores a snapshot with all its parts, or nothing of it: D1 runs a batch as one transaction, so no run that is cut
 * off can leave a half one. Rejects when the household has one for that week already.
 */
export async function saveSnapshot(
  db: D1Database,
  householdId: HouseholdId,
  { id, week, takenAt, bytes }: StoredSnapshot,
  parts: readonly Uint8Array[],
): Promise<void> {
  const addPart = db.prepare(
    'INSERT INTO snapshot_parts (snapshot_id, position, content) VALUES (?, ?, ?)',
  );
  await db.batch([
    db
      .prepare(
        'INSERT INTO snapshots (id, household_id, week, taken_at, bytes) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(id, householdId, week, takenAt, bytes),
    ...parts.map((part, position) => addPart.bind(id, position, base64url.encode(part))),
  ]);
}

/**
 * The parts of one snapshot in order, or `null` when this household has none with that id. Whether they are complete
 * is for `unpackSnapshotJson` to find out.
 */
export async function readSnapshotParts(
  db: D1Database,
  householdId: HouseholdId,
  id: string,
): Promise<Uint8Array[] | null> {
  const { results } = await db
    .prepare(
      `SELECT part.content FROM snapshots AS snapshot
       LEFT JOIN snapshot_parts AS part ON part.snapshot_id = snapshot.id
       WHERE snapshot.household_id = ? AND snapshot.id = ? ORDER BY part.position`,
    )
    .bind(householdId, id)
    .all<{ content: string | null }>();
  if (results.length === 0) return null;
  return results.flatMap(({ content }) => (content === null ? [] : [decode(content)]));
}

function decode(content: string): Uint8Array {
  try {
    return base64url.decode(content);
  } catch (cause) {
    throw new SnapshotDamagedError('A part of the snapshot is not base64url.', { cause });
  }
}

/** Their parts go with them. */
export async function deleteSnapshots(
  db: D1Database,
  householdId: HouseholdId,
  ids: readonly string[],
): Promise<void> {
  const remove = db.prepare('DELETE FROM snapshots WHERE household_id = ? AND id = ?');
  if (ids.length > 0) await db.batch(ids.map((id) => remove.bind(householdId, id)));
}
