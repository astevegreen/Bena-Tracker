import type { HouseholdId, MemberId } from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';
import { notBuilt } from './respond.ts';

export interface SignedInMember {
  uid: string;
  householdId: HouseholdId;
  memberId: MemberId;
}

/**
 * Who sent this request, from the ID token in `Authorization: Bearer`. Throws `unauthenticated` without a valid
 * token for a verified email address, and `forbidden` when that address isn't on the household's allowlist. Every
 * route for signed-in members calls it first.
 */
export function requireMember(_request: Request, _env: Env): Promise<SignedInMember> {
  return Promise.reject(notBuilt('Sign-in'));
}
