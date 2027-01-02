import { ServiceError, SNAPSHOT_PATHS, type SnapshotInfo } from '../../src/shared/api/index.ts';
import type { HouseholdId } from '../../src/shared/domain/index.ts';
import { SnapshotDamagedError, unpackSnapshotJson } from '../../src/shared/snapshot/index.ts';
import type { Env } from '../env.ts';
import { requireMember } from '../lib/auth.ts';
import { json } from '../lib/respond.ts';
import { listSnapshots, readSnapshotParts } from '../lib/snapshot-store.ts';
import type { WorkerRoute } from '../types.ts';

/** The weekly backups. The wire format is in `src/shared/api/snapshots.ts`. */
export const snapshotsRoute: WorkerRoute = {
  id: 'snapshots',
  paths: [SNAPSHOT_PATHS.list],
  async handle(request, env) {
    const { householdId } = await requireMember(request, env);
    const { pathname } = new URL(request.url);
    if (request.method === 'GET') {
      if (pathname === SNAPSHOT_PATHS.list) return json(await list(env, householdId));
      // Ids are UUIDs, so anything that would need decoding is no id.
      const id = pathname.slice(SNAPSHOT_PATHS.one('').length);
      if (/^[\w-]+$/.test(id)) return await download(env, householdId, id);
    }
    throw new ServiceError('not_found', 'There is nothing at this address.');
  },
};

async function list(env: Env, householdId: HouseholdId): Promise<SnapshotInfo[]> {
  const stored = await listSnapshots(env.DB, householdId);
  return stored.map(({ id, takenAt, bytes }) => ({ id, takenAt, bytes }));
}

async function download(env: Env, householdId: HouseholdId, id: string): Promise<Response> {
  try {
    const parts = await readSnapshotParts(env.DB, householdId, id);
    if (!parts) throw new ServiceError('not_found', 'There is no such backup.');
    // Checked as a whole before the first byte goes out. It is JSON already, so it isn't parsed and written again.
    return new Response(await unpackSnapshotJson(parts), {
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (error) {
    if (!(error instanceof SnapshotDamagedError)) throw error;
    console.error('A stored snapshot is damaged');
    throw new ServiceError('unavailable', 'This backup is damaged and can’t be downloaded.');
  }
}
