// Browsers with a push subscription, and the push service that takes messages for them.
import { createECDH, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import type { PushMessage, PushSubscriptionData } from '../../src/shared/api/index.ts';
import { decryptPush } from './web-push-receiver.ts';

/** Made anew on every run, as `docs/deploy.md` has the owner make theirs. */
export function vapidVars(): Record<string, string> {
  const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'jwk',
  }) as { x: string; y: string; d: string };
  const point = [Buffer.of(4), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')];
  return {
    VAPID_PUBLIC_KEY: Buffer.concat(point).toString('base64url'),
    VAPID_PRIVATE_KEY: d,
    VAPID_SUBJECT: 'mailto:push@example.com',
  };
}

export interface Browser {
  subscription: PushSubscriptionData;
  /** What the push service answers for it. */
  status: number;
  /** The messages it got, decrypted. */
  messages: PushMessage[];
  /** The headers they came with. */
  headers: Headers[];
}

export class PushService {
  readonly browsers: Browser[] = [];

  subscribe(): Browser {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const auth = randomBytes(16);
    const browser: Browser = {
      subscription: {
        endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
        keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
      },
      status: 201,
      messages: [],
      headers: [],
    };
    this.browsers.push(browser);
    this.#read.set(browser, (body) => JSON.parse(decryptPush(body, ecdh, auth)) as PushMessage);
    return browser;
  }

  readonly #read = new Map<Browser, (body: Uint8Array) => PushMessage>();

  /** Called for every message, before it is taken. */
  before: ((browser: Browser) => Promise<void>) | undefined;

  readonly answer = async (request: Request): Promise<Response> => {
    const browser = this.browsers.find((b) => b.subscription.endpoint === request.url);
    if (!browser) return new Response(null, { status: 404 });
    await this.before?.(browser);
    if (browser.status < 300) {
      const body = new Uint8Array(await request.arrayBuffer());
      const message = this.#read.get(browser)?.(body);
      if (message) browser.messages.push(message);
      browser.headers.push(new Headers([...request.headers]));
    }
    return new Response(null, { status: browser.status });
  };
}
