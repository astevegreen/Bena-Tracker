import { createECDH, generateKeyPairSync, randomBytes } from 'node:crypto';
import { base64url, importJWK, jwtVerify } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  encryptPush,
  isPushEndpoint,
  MAX_PUSH_BYTES,
  sendPush,
  vapidAuthorization,
  vapidPublicKey,
} from '../../worker/lib/web-push.ts';
import type { Env } from '../../worker/env.ts';
import { startTestWorker, type TestWorker } from './harness.ts';
import { decryptPush } from './web-push-receiver.ts';

const SUBJECT = 'mailto:push@example.com';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/made-up-device';

/** Made anew on every run, as `docs/deploy.md` has the owner make theirs. */
const vapid = (() => {
  const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'jwk',
  }) as { x: string; y: string; d: string };
  const point = Buffer.concat([
    Buffer.of(4),
    Buffer.from(x, 'base64url'),
    Buffer.from(y, 'base64url'),
  ]);
  return {
    VAPID_PUBLIC_KEY: point.toString('base64url'),
    VAPID_PRIVATE_KEY: d,
    VAPID_SUBJECT: SUBJECT,
  };
})();

/** A browser that has subscribed. */
const browser = (() => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const keys = { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') };
  return { keys, read: (body: Uint8Array) => decryptPush(body, ecdh, auth) };
})();

/** What a push service checks: the signature by the key the header names. */
async function verifyVapid(header: string, audience: string, currentDate?: Date) {
  const { t, k } = /^vapid t=(?<t>[\w.-]+), ?k=(?<k>[\w-]+)$/.exec(header)?.groups ?? {};
  const point = base64url.decode(k ?? '');
  expect(point).toHaveLength(65);
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64url.encode(point.subarray(1, 33)),
    y: base64url.encode(point.subarray(33)),
  };
  const key = await importJWK(jwk, 'ES256');
  return await jwtVerify(t ?? '', key, { audience, ...(currentDate && { currentDate }) });
}

let worker: TestWorker;
let sent: { url: string; headers: Headers; body: Uint8Array }[] = [];
let pushServiceStatus = 201;

beforeAll(async () => {
  worker = await startTestWorker({
    main: 'tests/worker/lib-entry.ts',
    vars: vapid,
    outbound: async (request) => {
      sent.push({
        url: request.url,
        headers: new Headers([...request.headers]),
        body: new Uint8Array(await request.arrayBuffer()),
      });
      return new Response(null, { status: pushServiceStatus });
    },
  });
});

beforeEach(() => {
  sent = [];
  pushServiceStatus = 201;
});

afterAll(async () => {
  await worker?.stop();
});

const call = async (name: string, ...args: unknown[]) => {
  const response = await worker.fetch(`/api/${name}`, {
    method: 'POST',
    body: JSON.stringify(args),
  });
  return { status: response.status, body: (await response.json()) as { result?: unknown } };
};

describe('the published examples', () => {
  // RFC 8291, section 5 and appendix A. Everybody's example, so these are nobody's keys.
  test('a message is encrypted to the very bytes of RFC 8291', async () => {
    const { body } = await call('encryptPush', {
      message: 'When I grow up, I want to be a watermelon',
      keys: {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      salt: 'DGv6ra1nlYgDCS1FRnbzlw',
      sender: rfcSender(),
    });
    expect(body.result).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6Tlz' +
        'AC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  // RFC 8292, section 2.4: the reader used for our own header below accepts the standard's.
  test('the header of RFC 8292 reads the same way', async () => {
    const { payload } = await verifyVapid(
      'vapid t=eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1haWx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_HLGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA, k=BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs',
      'https://push.example.net',
      new Date(1453523768_000 - 1000),
    );
    expect(payload.sub).toBe('mailto:push@example.com');
  });
});

/** RFC 8291's application server key pair. */
function rfcSender() {
  const publicKey =
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const point = Buffer.from(publicKey, 'base64url');
  const privateKey = {
    kty: 'EC',
    crv: 'P-256',
    x: point.subarray(1, 33).toString('base64url'),
    y: point.subarray(33).toString('base64url'),
    d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  };
  return { publicKey, privateKey };
}

describe('sending', () => {
  const message = { title: 'Example', body: 'Made-up text – with an accent: é', url: '/tab/today' };

  test('the browser can read it, and the push service can tell who sent it', async () => {
    const { body } = await call('sendPush', { endpoint: ENDPOINT, keys: browser.keys }, message, {
      ttlSeconds: 60,
      topic: 'digest',
    });
    expect(body.result).toEqual({ outcome: 'sent', status: 201 });
    expect(sent).toHaveLength(1);
    const { url, headers, body: bytes } = sent[0] as (typeof sent)[0];
    expect(url).toBe(ENDPOINT);
    expect(headers.get('content-encoding')).toBe('aes128gcm');
    expect(headers.get('ttl')).toBe('60');
    expect(headers.get('topic')).toBe('digest');
    expect(JSON.parse(browser.read(bytes))).toEqual(message);

    const authorization = headers.get('authorization') ?? '';
    const { payload } = await verifyVapid(authorization, 'https://fcm.googleapis.com');
    expect(payload.sub).toBe(SUBJECT);
    expect(authorization).toContain(`k=${vapid.VAPID_PUBLIC_KEY}`);
    const hours = ((payload.exp ?? 0) - Date.now() / 1000) / 3600;
    expect(hours).toBeGreaterThan(1);
    expect(hours).toBeLessThan(24);
  });

  test.each([
    [201, 'sent'],
    [404, 'gone'],
    [410, 'gone'],
    [307, 'failed'],
    [413, 'failed'],
    [429, 'failed'],
    [500, 'failed'],
  ])('an answer of %i means %s', async (status, outcome) => {
    pushServiceStatus = status;
    const { body } = await call('sendPush', { endpoint: ENDPOINT, keys: browser.keys }, message);
    expect(body.result).toEqual({ outcome, status });
  });

  test('nothing is sent to an address that is no push service', async () => {
    const subscription = { endpoint: 'https://push.example.com/x', keys: browser.keys };
    const { body } = await call('sendPush', subscription, message);
    expect(body.result).toEqual({ outcome: 'failed', status: 0 });
    expect(sent).toEqual([]);
  });
});

describe('one bad device never stops the others', () => {
  const env = vapid as unknown as Env;
  const message = { title: 'Example', body: 'Made-up text', url: '/tab/today' };
  const undelivered = { outcome: 'failed', status: 0 };

  test.each([
    ['a key that is no point', { ...browser.keys, p256dh: 'AAAA' }],
    ['a key that is no base64', { ...browser.keys, p256dh: '%%%' }],
    ['a secret that is no base64', { ...browser.keys, auth: '%%%' }],
  ])('%s', async (_what, keys) => {
    const { body } = await call('sendPush', { endpoint: ENDPOINT, keys }, message);
    expect(body.result).toEqual(undelivered);
    expect(sent).toEqual([]);
  });

  test('a push service that cannot be reached', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('made-up failure')));
    const result = await sendPush(env, { endpoint: ENDPOINT, keys: browser.keys }, message);
    vi.unstubAllGlobals();
    expect(result).toEqual(undelivered);
  });

  test('but a message too long for every device is an error', async () => {
    const long = { ...message, body: 'a'.repeat(MAX_PUSH_BYTES) };
    const subscription = { endpoint: ENDPOINT, keys: browser.keys };
    await expect(sendPush(env, subscription, long)).rejects.toThrow('over');
  });
});

test('two messages never share a salt or a sender key', async () => {
  const text = new TextEncoder().encode('the same text');
  const [a, b] = await Promise.all([
    encryptPush(text, browser.keys),
    encryptPush(text, browser.keys),
  ]);
  expect(a.subarray(0, 16)).not.toEqual(b.subarray(0, 16));
  expect(a.subarray(21, 86)).not.toEqual(b.subarray(21, 86));
});

test('the longest message fills a 4096-byte body, and one more byte is refused', async () => {
  const body = await encryptPush(new Uint8Array(MAX_PUSH_BYTES).fill(97), browser.keys);
  expect(body).toHaveLength(4096);
  expect(browser.read(body)).toBe('a'.repeat(MAX_PUSH_BYTES));
  await expect(encryptPush(new Uint8Array(MAX_PUSH_BYTES + 1), browser.keys)).rejects.toThrow(
    'over',
  );
});

test.each([
  ['https://fcm.googleapis.com/fcm/send/x', true],
  ['https://updates.push.services.mozilla.com/wpush/v2/x', true],
  ['https://web.push.apple.com/x', true],
  ['https://db5p.notify.windows.com/w/?token=x', true],
  ['http://fcm.googleapis.com/fcm/send/x', false],
  ['https://fcm.googleapis.com:8443/x', false],
  ['https://fcm.googleapis.com@example.com/x', false],
  ['https://someone@fcm.googleapis.com/x', false],
  ['https://fcm.googleapis.com.example.com/x', false],
  ['https://notgoogle.com/x', false],
  ['https://127.0.0.1/x', false],
  ['nonsense', false],
])('push service? %s: %s', (endpoint, expected) => {
  expect(isPushEndpoint(endpoint)).toBe(expected);
});

describe('without usable secrets', () => {
  const env = (vars: Partial<typeof vapid>) => ({ ...vapid, ...vars }) as unknown as Env;

  test('it says that push is not set up', () => {
    expect(() => vapidPublicKey({} as Env)).toThrow('Push is not set up');
    expect(vapidPublicKey(env({}))).toBe(vapid.VAPID_PUBLIC_KEY);
  });

  test.each([
    ['a public key of another format', { VAPID_PUBLIC_KEY: 'AAAA' }],
    ['a private key of another length', { VAPID_PRIVATE_KEY: 'AAAA' }],
    ['a contact that is no address', { VAPID_SUBJECT: 'push@example.com' }],
  ])('%s counts as not set up', async (_what, vars) => {
    await expect(vapidAuthorization(env(vars), ENDPOINT)).rejects.toMatchObject({
      code: 'not_configured',
    });
  });
});
