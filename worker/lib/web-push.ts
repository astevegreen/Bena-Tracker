// Web Push with WebCrypto alone: the message is encrypted for one browser (RFC 8291, in the encoding of RFC 8188),
// and the request is signed so that the push service knows the sender (VAPID, RFC 8292).
import { base64url, importJWK, SignJWT } from 'jose';
import type { PushMessage, PushSubscriptionData } from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import { notSetUp } from './respond.ts';

/** Every push service takes a body of this size; larger ones may be refused. */
const MAX_BODY = 4096;
const SALT_BYTES = 16;
const KEY_BYTES = 65;
/** Salt, record size, key length and key: what comes before the encrypted text. */
const HEADER_BYTES = SALT_BYTES + 4 + 1 + KEY_BYTES;
/** The end mark and the authentication tag. */
const OVERHEAD_BYTES = 1 + 16;

/** The longest message, in UTF-8 bytes. */
export const MAX_PUSH_BYTES = MAX_BODY - HEADER_BYTES - OVERHEAD_BYTES;

/** At most 24 hours by the standard. */
const VAPID_SECONDS = 12 * 3600;

const P256 = { name: 'ECDH', namedCurve: 'P-256' };
const utf8 = new TextEncoder();

/**
 * - `sent`: the push service took it
 * - `gone`: the browser dropped this subscription, so delete it
 * - `failed`: not delivered; `status` is the push service's answer, or 0 without one: it can't be reached, or the
 *   subscription's address or keys are unusable
 */
export interface PushResult {
  outcome: 'sent' | 'gone' | 'failed';
  status: number;
}

export interface PushOptions {
  /** How long the push service keeps it for a device that is offline. Default: a day. */
  ttlSeconds?: number;
  /** A later message with the same topic replaces one that isn't delivered yet. At most 32 letters and digits. */
  topic?: string;
}

/** The key a browser subscribes with. Throws `not_configured` when push is not set up. */
export function vapidPublicKey(env: Env): string {
  return vapidSettings(env).publicKey;
}

/**
 * Sends one message to one browser. The app's service worker gets `message` as JSON. Never put an endpoint in
 * a log or an error: whoever has it can reach the device.
 *
 * What is wrong with one subscription is a result and not an error, so a loop goes on to the next one. It throws
 * only for what would fail for every device: `not_configured`, or a message over `MAX_PUSH_BYTES`.
 */
export async function sendPush(
  env: Env,
  subscription: PushSubscriptionData,
  message: PushMessage,
  options: PushOptions = {},
): Promise<PushResult> {
  const undelivered: PushResult = { outcome: 'failed', status: 0 };
  vapidSettings(env);
  const text = utf8.encode(JSON.stringify(message));
  requireFits(text);
  if (!isPushEndpoint(subscription.endpoint)) return undelivered;
  const authorization = await vapidAuthorization(env, subscription.endpoint);
  const body = await encryptPush(text, subscription.keys).catch(() => null);
  if (!body) return undelivered;
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      authorization,
      'content-type': 'application/octet-stream',
      'content-encoding': 'aes128gcm',
      ttl: String(options.ttlSeconds ?? 86_400),
      ...(options.topic !== undefined && { topic: options.topic }),
    },
    body,
  }).catch(() => null);
  if (!response) return undelivered;
  await response.body?.cancel();
  const { status } = response;
  const outcome = response.ok ? 'sent' : status === 404 || status === 410 ? 'gone' : 'failed';
  return { outcome, status };
}

function requireFits(text: Uint8Array) {
  if (text.length > MAX_PUSH_BYTES) throw new Error(`Push message over ${MAX_PUSH_BYTES} bytes`);
}

/** Chrome and the browsers built on it, Firefox, Safari, Edge. Google uses more than one host. */
const PUSH_DOMAINS = [
  '.googleapis.com',
  '.google.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
];

/**
 * Whether an address belongs to a browser maker's push service. A subscription comes from the browser, so without
 * this check a member could make the Worker post to any address. Check it before storing one.
 */
export function isPushEndpoint(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  return (
    protocol === 'https:' &&
    port === '' &&
    username === '' &&
    password === '' &&
    PUSH_DOMAINS.some((domain) => hostname.endsWith(domain))
  );
}

/** The `Authorization` header that names this server to the push service behind `endpoint`. */
export async function vapidAuthorization(
  env: Env,
  endpoint: string,
  now: Date = new Date(),
): Promise<string> {
  const { publicKey, privateKey, subject } = vapidSettings(env);
  const point = base64url.decode(publicKey);
  const key = await importJWK(
    {
      kty: 'EC',
      crv: 'P-256',
      x: base64url.encode(point.subarray(1, 33)),
      y: base64url.encode(point.subarray(33)),
      d: privateKey,
    },
    'ES256',
  ).catch(() => {
    throw unusable();
  });
  const token = await new SignJWT()
    .setProtectedHeader({ typ: 'JWT', alg: 'ES256' })
    .setAudience(new URL(endpoint).origin)
    .setSubject(subject)
    .setExpirationTime(Math.floor(now.getTime() / 1000) + VAPID_SECONDS)
    .sign(key);
  return `vapid t=${token}, k=${publicKey}`;
}

function vapidSettings(env: Env) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) throw notSetUp('Push');
  // 65 bytes that start with 4, and 32 bytes, both in base64url without padding.
  if (!/^B[\w-]{86}$/.test(VAPID_PUBLIC_KEY) || !/^[\w-]{43}$/.test(VAPID_PRIVATE_KEY))
    throw unusable();
  if (!/^(mailto:|https:\/\/)\S+$/.test(VAPID_SUBJECT)) throw unusable();
  return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT };
}

function unusable() {
  console.error('The VAPID_ secrets are not a usable key pair and contact');
  return notSetUp('Push');
}

/** What the standard's example fixes and a real message takes at random. */
export interface PushRandomness {
  salt: Uint8Array;
  sender: CryptoKeyPair;
}

/** The body of a push request. Only the browser that made `keys` can read it. */
export async function encryptPush(
  message: Uint8Array,
  keys: PushSubscriptionData['keys'],
  random?: PushRandomness,
): Promise<Uint8Array> {
  requireFits(message);
  const salt = random?.salt ?? crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const sender = random?.sender ?? (await generateSender());

  const receiverPoint = base64url.decode(keys.p256dh);
  const receiver = await crypto.subtle.importKey('raw', receiverPoint, P256, false, []);
  const senderPoint = await rawKey(sender.publicKey);
  const shared = await sharedSecret(sender.privateKey, receiver);

  const info = concat(utf8.encode('WebPush: info\0'), receiverPoint, senderPoint);
  const secret = await hkdf(shared, base64url.decode(keys.auth), info, 32);
  const contentKey = await hkdf(secret, salt, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(secret, salt, utf8.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // One record, which is the last one: that is what the 2 says.
  const padded = concat(message, Uint8Array.of(2));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, padded);

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, MAX_BODY);
  return concat(salt, recordSize, Uint8Array.of(KEY_BYTES), senderPoint, new Uint8Array(sealed));
}

const generateSender = async () =>
  (await crypto.subtle.generateKey(P256, false, ['deriveBits'])) as CryptoKeyPair;

const rawKey = async (key: CryptoKey) =>
  new Uint8Array((await crypto.subtle.exportKey('raw', key)) as ArrayBuffer);

async function sharedSecret(privateKey: CryptoKey, publicKey: CryptoKey): Promise<Uint8Array> {
  const algorithm = { name: 'ECDH', public: publicKey };
  // Cloudflare's types call the field `$public`; the runtime reads `public`, as the standard says.
  const bits = crypto.subtle.deriveBits(
    algorithm as unknown as SubtleCryptoDeriveKeyAlgorithm,
    privateKey,
    256,
  );
  return new Uint8Array(await bits);
}

async function hkdf(
  secret: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  bytes: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const algorithm = { name: 'HKDF', hash: 'SHA-256', salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(algorithm, key, bytes * 8));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}
