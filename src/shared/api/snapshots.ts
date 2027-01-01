// The weekly backups the Worker keeps.
import type { IsoInstant } from '../domain/index.ts';

export const SNAPSHOT_PATHS = {
  /** GET: the list, newest first. */
  list: '/api/snapshots',
  /** GET: one `HouseholdBackup`. */
  one: (id: string) => `/api/snapshots/${encodeURIComponent(id)}`,
} as const;

export const SNAPSHOTS_KEPT = 8;

export interface SnapshotInfo {
  id: string;
  takenAt: IsoInstant;
  /** Size of the uncompressed JSON. */
  bytes: number;
}
