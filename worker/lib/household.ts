import type { HouseholdData, HouseholdId } from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';
import { notBuilt } from './respond.ts';

/** The households this deployment serves, for the daily jobs. */
export function listHouseholds(_env: Env): Promise<HouseholdId[]> {
  return Promise.reject(notBuilt('The household reader'));
}

/** Reads a household with the read-only service account. The Worker never writes household data. */
export function readHousehold(_env: Env, _householdId: HouseholdId): Promise<HouseholdData> {
  return Promise.reject(notBuilt('The household reader'));
}
