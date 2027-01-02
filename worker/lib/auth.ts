import { ServiceError } from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import { firebaseProject } from './firestore-rest.ts';
import { type AllowlistEntry, readAllowlistEntry } from './household.ts';
import { verifyIdToken } from './id-token.ts';

export interface SignedInMember extends AllowlistEntry {
  uid: string;
}

/** How long an isolate goes on without asking the allowlist again, so how long a removed member keeps access here. */
const ALLOWLIST_MS = 60_000;
const MAX_REMEMBERED = 200;

/** By project and address. Refusals are kept too: any Google account can ask, and must not cost a read each time. */
const remembered = new Map<string, { entry: AllowlistEntry | null; until: number }>();

/**
 * Who sent this request, from the ID token in `Authorization: Bearer`. Throws `unauthenticated` without a valid
 * token for a verified email address, `forbidden` when that address isn't on the household's allowlist, and
 * `not_configured` when sign-in is not set up. Every route for signed-in members calls it first.
 *
 * Any Google account can get a valid token, so the allowlist is what decides. No error says which address asked.
 */
export async function requireMember(request: Request, env: Env): Promise<SignedInMember> {
  firebaseProject(env, 'Sign-in');
  const token = /^Bearer +([\w-]+\.[\w-]+\.[\w-]*)$/i.exec(
    request.headers.get('authorization') ?? '',
  )?.[1];
  if (!token) throw new ServiceError('unauthenticated', 'Sign in first.');
  const { uid, email } = await verifyIdToken(env, token);
  const entry = await allowlistEntry(env, email);
  if (!entry) throw new ServiceError('forbidden', 'This account is not a member of the household.');
  return { uid, ...entry };
}

async function allowlistEntry(env: Env, email: string): Promise<AllowlistEntry | null> {
  const key = `${env.FIREBASE_PROJECT_ID ?? ''}/${email}`;
  const now = Date.now();
  const known = remembered.get(key);
  if (known && now < known.until) return known.entry;
  const entry = await readAllowlistEntry(env, email);
  remembered.delete(key);
  remembered.set(key, { entry, until: now + ALLOWLIST_MS });
  // A Map keeps the order of insertion, so the first key is the oldest.
  for (const oldest of remembered.keys()) {
    if (remembered.size <= MAX_REMEMBERED) break;
    remembered.delete(oldest);
  }
  return entry;
}
