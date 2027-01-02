// A Worker for tests alone: it calls functions of `worker/lib/` that have no address of their own, so they run in
// Cloudflare's runtime. The name of the function is the path, and its arguments are the JSON body.
import { base64url } from 'jose';
import type { Env } from '../../worker/env.ts';
import { requireMember } from '../../worker/lib/auth.ts';
import { listAllowlist, listHouseholds, readHousehold } from '../../worker/lib/household.ts';
import { errorResponse, json } from '../../worker/lib/respond.ts';
import { accessToken } from '../../worker/lib/service-account.ts';
import { encryptPush, sendPush, vapidAuthorization } from '../../worker/lib/web-push.ts';

const calls = {
  accessToken: (env: Env) => accessToken(env),
  listAllowlist: (env: Env) => listAllowlist(env),
  listHouseholds: (env: Env) => listHouseholds(env),
  readHousehold: (env: Env, id: string) => readHousehold(env, id),
  sendPush: (env: Env, ...args: Parameters<Tail<typeof sendPush>>) => sendPush(env, ...args),
  vapidAuthorization: (env: Env, endpoint: string) => vapidAuthorization(env, endpoint),
  /** With a given salt and sender key, as in the standard's example. */
  encryptPush: async (
    _env: Env,
    input: {
      message: string;
      keys: { p256dh: string; auth: string };
      salt: string;
      sender: { publicKey: string; privateKey: JsonWebKey };
    },
  ) => {
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const body = await encryptPush(new TextEncoder().encode(input.message), input.keys, {
      salt: base64url.decode(input.salt),
      sender: {
        publicKey: await crypto.subtle.importKey(
          'raw',
          base64url.decode(input.sender.publicKey),
          curve,
          true,
          [],
        ),
        privateKey: await crypto.subtle.importKey('jwk', input.sender.privateKey, curve, false, [
          'deriveBits',
        ]),
      },
    });
    return base64url.encode(body);
  },
};

type Tail<F> = F extends (env: Env, ...rest: infer R) => unknown ? (...args: R) => void : never;

export default {
  async fetch(request, env) {
    const name = new URL(request.url).pathname.replace('/api/', '');
    const call = calls[name as keyof typeof calls] as (
      env: Env,
      ...args: unknown[]
    ) => Promise<unknown>;
    try {
      if (name === 'requireMember') return json({ result: await requireMember(request, env) });
      return json({ result: await call(env, ...(await request.json<unknown[]>())) });
    } catch (error) {
      return errorResponse(error);
    }
  },
} satisfies ExportedHandler<Env>;
