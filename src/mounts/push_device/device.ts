// This device and the weekly message: the person's switch, the browser's subscription, and the server's note of it.
// The switch and the subscription are this device's own. Taking the subscription away here stops the messages even
// when the server can't be told, since the server drops an address that no longer answers.
import type { PushService } from '../../data/service.ts';
import type { PushSubscriptionData } from '../../shared/api/index.ts';
import { isAllowed, pushSupport } from './support.ts';

/** Whose switch it is: another person who signs in on this device starts with their own. */
export interface Owner {
  householdId: string;
  memberId: string;
}

/** How long each step may take before the app goes on without it. */
export const LIMITS = {
  /** After a start, in the background: a first visit installs the service worker first. */
  start: 60_000,
  /** After a tap on the switch, once the permission is answered. */
  switching: 20_000,
  /** Before a sign-out, which a dead connection must not hold up. */
  leaving: 3_000,
};

/** The app's service worker didn't get ready: development has none, and a first visit may still be installing it. */
export class NotReady extends Error {
  override name = 'NotReady';
}

const storageKey = ({ householdId, memberId }: Owner) => `bena:push:${householdId}/${memberId}`;

/** What storage wouldn't take, so that the switch still holds until the app closes. */
const unsaved = new Map<string, boolean>();

export function isSwitchedOn(owner: Owner): boolean {
  const held = unsaved.get(storageKey(owner));
  if (held !== undefined) return held;
  try {
    return localStorage.getItem(storageKey(owner)) === 'on';
  } catch {
    return false;
  }
}

function remember(owner: Owner, on: boolean): void {
  try {
    if (on) localStorage.setItem(storageKey(owner), 'on');
    else localStorage.removeItem(storageKey(owner));
    unsaved.delete(storageKey(owner));
  } catch {
    unsaved.set(storageKey(owner), on);
  }
}

/** The sessions that have ended. None comes back, and what one still has under way takes itself back. */
const ended = new WeakSet<PushService>();
/** The sessions in the middle of a sign-out, which may still not happen. */
const leaving = new WeakSet<PushService>();
const isCurrent = (push: PushService) => !ended.has(push) && !leaving.has(push);

const wanted = (push: PushService, owner: Owner) =>
  isCurrent(push) && isSwitchedOn(owner) && isAllowed();

async function within<T>(work: Promise<T>, limitMs: number, late: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(late()), limitMs);
  });
  try {
    return await Promise.race([work, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

const tooSlow = () => new Error('This took too long');

/** The subscription this browser holds now, if any. It doesn't wait for a service worker. */
async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager?.getSubscription()) ?? null;
}

const decodeKey = (base64url: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(base64url.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );

function madeFor(subscription: PushSubscription, key: Uint8Array): boolean {
  const own = subscription.options.applicationServerKey;
  if (!own) return true;
  const bytes = new Uint8Array(own);
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index]);
}

async function subscribe(
  registration: ServiceWorkerRegistration,
  serverKey: string,
): Promise<PushSubscription> {
  const key = decodeKey(serverKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing && madeFor(existing, key)) return existing;
  // The server has new keys, and a browser holds one subscription at a time.
  await existing?.unsubscribe();
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

function toData(subscription: PushSubscription): PushSubscriptionData {
  const { endpoint, keys } = subscription.toJSON();
  const { p256dh, auth } = keys ?? {};
  if (!endpoint || !p256dh || !auth) throw new Error('The browser’s subscription is incomplete');
  return { endpoint, keys: { p256dh, auth } };
}

/** Takes the subscription away here and on the server. Either alone stops the messages. */
async function remove(push: PushService, subscription: PushSubscription): Promise<void> {
  await Promise.allSettled([
    subscription.unsubscribe(),
    push.unregister(subscription.endpoint).catch((error: unknown) => {
      console.warn('The server could not be told to forget this device', error);
    }),
  ]);
}

async function removeCurrent(push: PushService): Promise<void> {
  const subscription = await currentSubscription();
  if (subscription) await remove(push, subscription);
}

interface Held {
  /** Of the subscriptions that the browser has had for this session in this tab. */
  endpoints: Set<string>;
  /** Until what it had at the start is among them. */
  first: Promise<unknown>;
}

const held = new WeakMap<PushService, Held>();

/** Once for a session, as early as it can be: notes what the browser holds for it already. */
export function startSession(push: PushService): Held {
  let mine = held.get(push);
  if (!mine) {
    const endpoints = new Set<string>();
    const first = currentSubscription().then(
      (subscription) => subscription && endpoints.add(subscription.endpoint),
      () => undefined,
    );
    mine = { endpoints, first };
    held.set(push, mine);
  }
  return mine;
}

/** Lets go of the browser's subscription only if this session has had it: by now it can be the next person's. */
async function dropOwn(push: PushService): Promise<void> {
  const { endpoints, first } = startSession(push);
  await first;
  const subscription = await currentSubscription();
  if (subscription && endpoints.has(subscription.endpoint)) await subscription.unsubscribe();
}

/**
 * For a session that ended by itself. It may be heard late, as when another tab signed out a while ago. What the
 * session still has under way takes itself back.
 */
export async function endSession(push: PushService): Promise<void> {
  ended.add(push);
  await dropOwn(push);
}

/** Lets go of the browser's subscription without a word to the server: for when nobody is signed in. */
export async function dropSubscription(): Promise<void> {
  const subscription = await currentSubscription();
  await subscription?.unsubscribe();
}

/** Subscribes this browser and tells the server, for as long as that is still wanted. `false`: it no longer was. */
async function register(push: PushService, owner: Owner, waitMs: number): Promise<boolean> {
  const registration = await within(navigator.serviceWorker.ready, waitMs, () => new NotReady());
  const serverKey = await push.publicKey();
  if (!wanted(push, owner)) return false;
  const subscription = await subscribe(registration, serverKey);
  startSession(push).endpoints.add(subscription.endpoint);
  if (!wanted(push, owner)) {
    await subscription.unsubscribe();
    return false;
  }
  await push.register(toData(subscription));
  // Switched off, or signed out, while it was on its way.
  if (!wanted(push, owner)) {
    await remove(push, subscription);
    return false;
  }
  return true;
}

/**
 * At a start, and after a sign-out that didn't happen. The server forgets a device whose member it can't find for a
 * while, and only this brings it back. It asks for nothing and shows nothing.
 *
 * With the switch off it removes what the browser still holds: another person's, or one that couldn't be removed.
 */
export async function registerAgain(push: PushService, owner: Owner): Promise<void> {
  // What the browser holds now may be the next person's.
  if (ended.has(push)) return;
  if (!isSwitchedOn(owner)) return removeCurrent(push);
  if (pushSupport() !== 'ready' || !wanted(push, owner)) return;
  await register(push, owner, LIMITS.start);
}

/** `gone`: the person signed out, or switched it off again, while this was under way. There is nothing to say. */
export type TurnedOn = 'on' | 'not-allowed' | 'gone';

/**
 * After a tap. It asks for permission first, as browsers only do that in answer to one. Rejects when the device
 * couldn't be registered, and the switch then stays off.
 */
export async function turnOn(push: PushService, owner: Owner): Promise<TurnedOn> {
  // Nothing may be awaited before this line.
  const answer = await Notification.requestPermission();
  // The question can stay open while the person signs out behind it.
  if (!isCurrent(push)) return 'gone';
  if (answer !== 'granted') return 'not-allowed';
  remember(owner, true);
  try {
    const work = register(push, owner, LIMITS.switching / 2);
    return (await within(work, LIMITS.switching, tooSlow)) && isCurrent(push) ? 'on' : 'gone';
  } catch (error) {
    remember(owner, false);
    await dropOwn(push).catch(() => undefined);
    if (!isCurrent(push)) return 'gone';
    throw error;
  }
}

/** Works without a connection too. */
export async function turnOff(push: PushService, owner: Owner): Promise<void> {
  remember(owner, false);
  await within(removeCurrent(push), LIMITS.leaving, tooSlow).catch((error: unknown) => {
    console.warn('This device is not fully removed yet', error);
  });
}

/**
 * Before a sign-out, while the session can still speak to the server. It never rejects and keeps to its limit. What
 * it returns registers the device again, for a person who stays signed in after all.
 */
export async function leaveDevice(push: PushService, owner: Owner): Promise<() => void> {
  leaving.add(push);
  const removed = removeCurrent(push).catch((error: unknown) => {
    console.warn('This device could not be removed', error);
  });
  const settled = () => within(removed, LIMITS.leaving, tooSlow).catch(() => undefined);
  await settled();
  return () => {
    leaving.delete(push);
    void settled()
      .then(() => registerAgain(push, owner))
      .catch((error: unknown) => {
        console.warn('This device could not be registered again', error);
      });
  };
}
