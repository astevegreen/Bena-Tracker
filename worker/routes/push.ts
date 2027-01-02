import { base64url } from 'jose';
import { PUSH_PATHS, type PushSubscriptionData, ServiceError } from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import { requireMember, type SignedInMember } from '../lib/auth.ts';
import { json, noContent } from '../lib/respond.ts';
import { isPushEndpoint, vapidPublicKey } from '../lib/web-push.ts';
import type { WorkerRoute } from '../types.ts';

/** Above it, the device that registered longest ago goes: nobody can see the list, so nobody could make room. */
export const MAX_DEVICES = 5;

/** The longest addresses, those of Windows, have several hundred characters. */
const MAX_ENDPOINT = 2048;
const MAX_BODY = 4096;

/** Push subscriptions. The wire format is in `src/shared/api/push.ts`. */
export const pushRoute: WorkerRoute = {
  id: 'push',
  paths: ['/api/push/'],
  async handle(request, env) {
    const member = await requireMember(request, env);
    switch (`${request.method} ${new URL(request.url).pathname}`) {
      case `GET ${PUSH_PATHS.key}`:
        return json(vapidPublicKey(env));
      case `POST ${PUSH_PATHS.subscriptions}`:
        // Without the keys nothing would ever be sent, so say so now.
        vapidPublicKey(env);
        await register(env, member, await readSubscription(request));
        return noContent();
      case `DELETE ${PUSH_PATHS.subscriptions}`:
        await unregister(env, member, readEndpoint(await readBody(request)));
        return noContent();
      default:
        throw new ServiceError('not_found', 'There is nothing at this address.');
    }
  },
};

async function register(
  env: Env,
  { householdId, memberId }: SignedInMember,
  { endpoint, keys }: PushSubscriptionData,
): Promise<void> {
  await env.DB.batch([
    // On a shared device the last one to register has it. The same member registering again, as an app does when it
    // starts, must not get this week's message again.
    env.DB.prepare(
      `INSERT INTO push_devices (endpoint, household_id, member_id, p256dh, auth, registered_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET
         household_id = excluded.household_id,
         member_id = excluded.member_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         registered_at = excluded.registered_at,
         digest_on = CASE
           WHEN household_id = excluded.household_id AND member_id = excluded.member_id THEN digest_on
         END`,
    ).bind(endpoint, householdId, memberId, keys.p256dh, keys.auth, new Date().toISOString()),
    env.DB.prepare(
      `DELETE FROM push_devices WHERE household_id = ?1 AND member_id = ?2 AND endpoint NOT IN (
         SELECT endpoint FROM push_devices WHERE household_id = ?1 AND member_id = ?2
         ORDER BY endpoint = ?3 DESC, registered_at DESC LIMIT ?4
       )`,
    ).bind(householdId, memberId, endpoint, MAX_DEVICES),
  ]);
}

/** Another member's device looks the same as one that isn't there: nothing happens. */
async function unregister(
  env: Env,
  { householdId, memberId }: SignedInMember,
  endpoint: string,
): Promise<void> {
  await env.DB.prepare(
    'DELETE FROM push_devices WHERE endpoint = ? AND household_id = ? AND member_id = ?',
  )
    .bind(endpoint, householdId, memberId)
    .run();
}

const invalid = () => new ServiceError('invalid', 'This is not a push subscription.');

/** The parser's own error quotes what it read, so it goes no further. */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw invalid();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (typeof body !== 'object' || body === null) throw invalid();
  return body as Record<string, unknown>;
}

function readEndpoint({ endpoint }: Record<string, unknown>): string {
  if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT) throw invalid();
  return endpoint;
}

async function readSubscription(request: Request): Promise<PushSubscriptionData> {
  const body = await readBody(request);
  const endpoint = readEndpoint(body);
  const { p256dh, auth } = (body.keys ?? {}) as Record<string, unknown>;
  if (!isPushEndpoint(endpoint)) throw invalid();
  // 16 bytes and 65 bytes, as browsers write them: base64url without padding.
  if (typeof auth !== 'string' || !/^[\w-]{22}$/.test(auth)) throw invalid();
  if (typeof p256dh !== 'string' || !/^[\w-]{87}$/.test(p256dh)) throw invalid();
  await crypto.subtle
    .importKey('raw', base64url.decode(p256dh), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
    .catch(() => {
      throw invalid();
    });
  return { endpoint, keys: { p256dh, auth } };
}
