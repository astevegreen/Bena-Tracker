// Checks a Firebase ID token the way Firebase documents it for servers without its Admin SDK:
// https://firebase.google.com/docs/auth/admin/verify-id-tokens
import { createLocalJWKSet, errors, type JSONWebKeySet, jwtVerify } from 'jose';
import { ServiceError } from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import { firebaseProject } from './firestore-rest.ts';

const KEYS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

/** How far Google's clock and this one may differ. */
const CLOCK_TOLERANCE_SECONDS = 10;

export interface VerifiedAccount {
  uid: string;
  /** A verified address, in lower case. */
  email: string;
}

type KeySet = ReturnType<typeof createLocalJWKSet>;

/** Per isolate, for as long as Google's answer says. Only the finished value: see service-account.ts. */
let keys: { set: KeySet; until: number } | undefined;

/** Throws `unauthenticated` for anything but a valid token of this project with a verified address. */
export async function verifyIdToken(env: Env, token: string): Promise<VerifiedAccount> {
  const project = firebaseProject(env, 'Sign-in');
  const keySet = await googleKeys();
  const { payload } = await jwtVerify(token, keySet, {
    algorithms: ['RS256'],
    issuer: `https://securetoken.google.com/${project}`,
    audience: project,
    requiredClaims: ['exp', 'iat', 'auth_time', 'sub'],
    // Also refuses a token from the future. Firebase gives each one an hour.
    maxTokenAge: '1h',
    clockTolerance: CLOCK_TOLERANCE_SECONDS,
  }).catch((error: unknown) => {
    throw error instanceof errors.JWTExpired
      ? new ServiceError('unauthenticated', 'This sign-in has expired. Sign in again.')
      : invalid();
  });
  const { sub, auth_time, email, email_verified } = payload;
  if (!sub || sub.length > 128) throw invalid();
  const now = Date.now() / 1000 + CLOCK_TOLERANCE_SECONDS;
  if (typeof auth_time !== 'number' || auth_time > now) throw invalid();
  if (typeof email !== 'string' || email === '' || email_verified !== true)
    throw new ServiceError('unauthenticated', 'This account has no verified email address.');
  return { uid: sub, email: lowerCase(email) };
}

const invalid = () =>
  new ServiceError('unauthenticated', 'This sign-in is not valid. Sign in again.');

/**
 * Plain letters only. `toLowerCase` also turns some other signs into plain letters (the Kelvin sign into a k), and
 * would take one address for another.
 */
const lowerCase = (email: string) => email.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

async function googleKeys(): Promise<KeySet> {
  if (keys && Date.now() < keys.until) return keys.set;
  const response = await fetch(KEYS_URL);
  if (!response.ok) throw new Error(`Google's sign-in keys answered ${response.status}`);
  const maxAge = /(?:^|[\s,])max-age=(\d+)/i.exec(response.headers.get('cache-control') ?? '')?.[1];
  const age = Number(response.headers.get('age') ?? 0) || 0;
  const seconds = Math.max(0, Number(maxAge ?? 0) - age);
  const set = createLocalJWKSet(await response.json<JSONWebKeySet>());
  keys = { set, until: Date.now() + seconds * 1000 };
  return set;
}
