import { SNAPSHOT_PATHS } from '../../src/shared/api/index.ts';
import type { WorkerRoute } from '../types.ts';
import { notBuilt } from '../lib/respond.ts';

/** The weekly backups. The wire format is in `src/shared/api/snapshots.ts`. */
export const snapshotsRoute: WorkerRoute = {
  id: 'snapshots',
  paths: [SNAPSHOT_PATHS.list],
  handle: () => Promise.reject(notBuilt('Snapshots')),
};
