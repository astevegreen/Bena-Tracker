// The Worker's weekly copy of a household: made, packed into parts, read back and thinned out.
import { SNAPSHOTS_KEPT, type SnapshotInfo } from '../api/snapshots.ts';
import { type HouseholdBackup, type HouseholdData, SCHEMA_VERSION } from '../domain/index.ts';
import { fromUtf8, gunzip, gzip, toUtf8 } from './gzip.ts';
import { joinParts, SnapshotDamagedError, splitParts } from './parts.ts';

export function buildBackup(data: HouseholdData, now: Date): HouseholdBackup {
  return { schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), data };
}

export interface PackedSnapshot {
  /** Size of the uncompressed JSON, for `SnapshotInfo`. */
  bytes: number;
  /** In order. Keep the order with them: reading needs it. */
  parts: Uint8Array[];
}

/** Compresses a backup into parts of at most `maxPartBytes` each. */
export async function packSnapshot(
  backup: HouseholdBackup,
  maxPartBytes: number,
): Promise<PackedSnapshot> {
  const json = toUtf8(JSON.stringify(backup));
  return { bytes: json.length, parts: splitParts(await gzip(json), maxPartBytes) };
}

/**
 * The backup's JSON, checked against the checksum it was stored with. For passing it on as it is: parsing and writing
 * it again would cost the Worker several milliseconds. Rejects with `SnapshotDamagedError`.
 */
export async function unpackSnapshotJson(parts: readonly Uint8Array[]): Promise<string> {
  const file = joinParts(parts);
  try {
    return fromUtf8(await gunzip(file));
  } catch (cause) {
    throw new SnapshotDamagedError('The snapshot is damaged and can’t be unpacked.', { cause });
  }
}

/** The backup itself. It may have an older `schemaVersion`, which is for the restore to handle. */
export async function unpackSnapshot(parts: readonly Uint8Array[]): Promise<HouseholdBackup> {
  // The checksum matched, so this is what `packSnapshot` wrote.
  return JSON.parse(await unpackSnapshotJson(parts)) as HouseholdBackup;
}

/** The ids to delete so that the newest `keep` are left. Call it with the new snapshot in the list, once it is saved. */
export function snapshotsToDelete(
  snapshots: readonly Pick<SnapshotInfo, 'id' | 'takenAt'>[],
  keep: number = SNAPSHOTS_KEPT,
): string[] {
  return snapshots
    .toSorted((a, b) => compare(b.takenAt, a.takenAt) || compare(b.id, a.id))
    .slice(keep)
    .map((snapshot) => snapshot.id);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
