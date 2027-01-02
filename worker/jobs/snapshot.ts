import type { HouseholdData, IsoDate, TimeZone } from '../../src/shared/domain/index.ts';
import { addDays, dateInZone } from '../../src/shared/periods/dates.ts';
import { buildBackup, packSnapshot, snapshotsToDelete } from '../../src/shared/snapshot/index.ts';
import type { StoredHousehold } from '../lib/household.ts';
import {
  deleteSnapshots,
  listSnapshots,
  MAX_PART_BYTES,
  saveSnapshot,
  type StoredSnapshot,
} from '../lib/snapshot-store.ts';
import { isWeeklyDay, WEEKLY_DAYS } from '../lib/weekly.ts';
import type { WorkerJob } from '../types.ts';

/** Once a week, keeps a copy of each household as it was read, and the latest eight of them. */
export const snapshotJob: WorkerJob = {
  id: 'snapshot',
  async run({ env, now, households }) {
    const all = await households();
    const failures: unknown[] = [];
    for (const household of all) {
      try {
        await keepWeeklySnapshot(env.DB, household, now);
      } catch (error) {
        console.error('A household’s weekly snapshot failed', error);
        failures.push(error);
      }
    }
    if (failures.length > 0)
      throw new AggregateError(
        failures,
        `Snapshots failed for ${failures.length} of ${all.length} households`,
      );
  },
};

async function keepWeeklySnapshot(
  db: D1Database,
  { id: householdId, data }: StoredHousehold,
  now: Date,
): Promise<void> {
  const week = snapshotWeek(now, data.settings.timezone);
  if (!week || !hasContent(data)) return;

  let stored = await listSnapshots(db, householdId);
  // A repeated run, or the day after a good one.
  if (!stored.some((snapshot) => snapshot.week === week)) {
    const backup = buildBackup(data, now);
    const { bytes, parts } = await packSnapshot(backup, MAX_PART_BYTES);
    const taken: StoredSnapshot = {
      id: crypto.randomUUID(),
      week,
      takenAt: backup.exportedAt,
      bytes,
    };
    await saveSnapshot(db, householdId, taken, parts);
    stored = [taken, ...stored];
  }
  // Also when there was nothing to store: the run that did may have been cut off before this.
  await deleteSnapshots(db, householdId, snapshotsToDelete(stored));
}

/**
 * The snapshot day that the run at `now` takes a snapshot for, or `null` when none is due. That is today, or
 * yesterday: a run that Cloudflare cut off or that couldn't read Firestore is made up for the day after. One day and no
 * more, which stays clear of the digest's day in every timezone.
 */
export function snapshotWeek(now: Date, timezone: TimeZone): IsoDate | null {
  const today = localDay(now, timezone);
  if (isWeeklyDay('snapshot', now, timezone)) return today;
  const yesterday = addDays(today, -1);
  return new Date(yesterday).getUTCDay() === WEEKLY_DAYS.snapshot ? yesterday : null;
}

function localDay(now: Date, timezone: TimeZone): IsoDate {
  try {
    return dateInZone(now, timezone);
  } catch {
    // The original error quotes the setting, and this one is logged.
    throw new Error('The household’s timezone is not a known one');
  }
}

/**
 * Whether there is anything to restore. Eight weeks of copies of an emptied household would push out every good one,
 * so those aren't taken. Names, settings and preferences alone don't count.
 */
const hasContent = (data: HouseholdData): boolean =>
  [
    data.cards,
    data.ledger,
    data.vouchers,
    data.offers,
    data.diningSpots,
    data.enrollments,
    data.aliases,
  ].some((items) => items.length > 0);
