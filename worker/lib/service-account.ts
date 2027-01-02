// Turns the service account's JSON key into a short-lived Google access token: a JWT signed here with WebCrypto
// (jose uses nothing else), exchanged at Google's token address. Google's own libraries need Node.
import { importPKCS8, SignJWT } from 'jose';
import type { Env } from '../env.ts';
import { notSetUp } from './respond.ts';

// Fixed, not read from the key file: whoever can edit that file must not choose where the signed JWT goes.
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/**
 * Google has no read-only scope for Firestore: its REST API takes this one or the one for all of Google Cloud. So
 * what keeps the Worker from writing is the account's role, Cloud Datastore Viewer (`docs/deploy.md`).
 */
const SCOPE = 'https://www.googleapis.com/auth/datastore';

/** A token is replaced this long before it ends, so it can't end during a run. */
const SPARE_MS = 5 * 60_000;

interface ServiceAccount {
  client_email: string;
  private_key: string;
  private_key_id?: string;
}

/** Per isolate. Only the finished value: a promise can't be shared between two requests of a Worker. */
let cached: { account: string; token: string; until: number } | undefined;

/** A token for the Firestore REST API. Throws `not_configured` without a usable key. */
export async function accessToken(env: Env, now: Date = new Date()): Promise<string> {
  const account = parseAccount(env.GOOGLE_SERVICE_ACCOUNT);
  const id = `${account.client_email}/${account.private_key_id ?? ''}`;
  if (cached?.account === id && now.getTime() < cached.until) return cached.token;

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await signAssertion(account, now),
    }),
  });
  // The answer's text is left out of the error: it names the account.
  if (!response.ok) throw new Error(`Google refused the service account (${response.status})`);
  const answer = await response.json<{ access_token?: unknown; expires_in?: unknown }>();
  if (typeof answer.access_token !== 'string' || typeof answer.expires_in !== 'number')
    throw new Error('Google answered without an access token');
  const until = now.getTime() + answer.expires_in * 1000 - SPARE_MS;
  cached = { account: id, token: answer.access_token, until };
  return answer.access_token;
}

async function signAssertion(account: ServiceAccount, now: Date): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const key = await importPKCS8(account.private_key, 'RS256').catch(() => {
    throw unusable();
  });
  return new SignJWT({ scope: SCOPE })
    .setProtectedHeader({
      alg: 'RS256',
      typ: 'JWT',
      ...(account.private_key_id !== undefined && { kid: account.private_key_id }),
    })
    .setIssuer(account.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 3600)
    .sign(key);
}

function parseAccount(json: string | undefined): ServiceAccount {
  if (!json) throw notSetUp('Reading the household');
  let value: Partial<ServiceAccount> | null;
  try {
    value = JSON.parse(json) as Partial<ServiceAccount> | null;
  } catch {
    // Not passed on: the parser's message quotes the text it failed on, which is the key.
    throw unusable();
  }
  const { client_email, private_key, private_key_id } = value ?? {};
  if (typeof client_email !== 'string' || typeof private_key !== 'string') throw unusable();
  return {
    client_email,
    private_key,
    ...(typeof private_key_id === 'string' && { private_key_id }),
  };
}

function unusable() {
  console.error('GOOGLE_SERVICE_ACCOUNT is not a usable service account key');
  return notSetUp('Reading the household');
}
