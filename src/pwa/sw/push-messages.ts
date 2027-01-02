// The weekly message: what it shows, and what a tap on it does. Nothing about the payload is taken on trust.

const TITLE = 'Bena-Tracker';
const BODY = 'Open the app to see what is coming up.';
const ICON = '/icons/icon-192.png';
/** The page listens for this type (src/mounts/push_device/open-from-message.ts). */
const OPEN = 'bena:open';

/** The Worker's own addresses are not pages of the app. */
const NOT_A_PAGE = /^\/(api|__)\//;

/** `URL.parse` is newer than some phones that receive messages. */
function parse(address: string, base?: string): URL | null {
  try {
    return new URL(address, base);
  } catch {
    return null;
  }
}

/**
 * The address of a page of the app, whatever was asked for: anything that isn't one becomes the start page, so that a
 * message can never lead elsewhere.
 */
export function appAddress(asked: unknown, origin: string): string {
  const home = `${origin}/`;
  if (typeof asked !== 'string') return home;
  const url = parse(asked, home);
  // `blob:` addresses carry the app's origin too.
  if (!url || url.origin !== origin || !/^https?:$/.test(url.protocol)) return home;
  if (NOT_A_PAGE.test(url.pathname)) return home;
  // Without this, two leading slashes would name another host wherever the path is read again.
  return `${origin}/${url.pathname.replace(/^\/+/, '')}${url.search}${url.hash}`;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** A browser requires a notification for every push, so a broken one still shows something. */
export function notificationFor(
  data: { json(): unknown } | null,
  origin: string,
): { title: string; options: NotificationOptions } {
  let payload: unknown;
  try {
    payload = data?.json();
  } catch {
    payload = null;
  }
  const { title, body, url, tag } = (
    typeof payload === 'object' && payload !== null ? payload : {}
  ) as Record<string, unknown>;
  const ownTag = text(tag);
  return {
    title: text(title) ?? TITLE,
    options: {
      body: text(body) ?? BODY,
      icon: ICON,
      data: { url: appAddress(url, origin) },
      ...(ownTag !== undefined && { tag: ownTag }),
    },
  };
}

interface Waiting {
  waitUntil(done: Promise<unknown>): void;
}

interface AppWindow {
  readonly url: string;
  focus?(): Promise<unknown>;
  postMessage(message: unknown): void;
}

/** The part of the worker's global this needs. */
export interface PushWorker {
  location: { origin: string };
  registration: {
    showNotification(title: string, options: NotificationOptions): Promise<void>;
  };
  clients: {
    matchAll(options: {
      type: 'window';
      includeUncontrolled: boolean;
    }): Promise<readonly AppWindow[]>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(
    type: 'push',
    listener: (event: Waiting & { data: { json(): unknown } | null }) => void,
  ): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: Waiting & { notification: { data: unknown; close(): void } }) => void,
  ): void;
}

const isPageOfApp = (address: string, origin: string) => {
  const url = parse(address);
  return url !== null && url.origin === origin && !NOT_A_PAGE.test(url.pathname);
};

/** Brings an open window of the app forward, or opens one. */
async function openApp(worker: PushWorker, address: string): Promise<void> {
  const windows = await worker.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.filter((window) => isPageOfApp(window.url, worker.location.origin));
  // The list starts with the one used last.
  const target = open.find((window) => window.url === address) ?? open[0];
  if (target?.focus) {
    try {
      await target.focus();
      target.postMessage({ type: OPEN, url: address });
      return;
    } catch {
      // Closed meanwhile, or the browser won't bring it forward.
    }
  }
  await worker.clients.openWindow(address);
}

export function listenForPush(worker: PushWorker): void {
  const { origin } = worker.location;
  worker.addEventListener('push', (event) => {
    const { title, options } = notificationFor(event.data, origin);
    event.waitUntil(worker.registration.showNotification(title, options));
  });
  worker.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const { url } = (event.notification.data ?? {}) as { url?: unknown };
    event.waitUntil(openApp(worker, appAddress(url, origin)));
  });
}
