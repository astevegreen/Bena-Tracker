// Web Push subscriptions, one per device. Whether the digest is sent is in the member's preferences.

export const PUSH_PATHS = {
  /** GET: the key a browser needs to subscribe. */
  key: '/api/push/key',
  /** POST a `PushSubscriptionData`; DELETE with `{ endpoint }`. */
  subscriptions: '/api/push/subscriptions',
} as const;

/** What `PushSubscription.toJSON()` gives. */
export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** The payload of a push message, for the service worker to show. */
export interface PushMessage {
  title: string;
  body: string;
  /** A path in the app. */
  url: string;
  /** A newer message with the same tag replaces the older one. */
  tag?: string;
}
