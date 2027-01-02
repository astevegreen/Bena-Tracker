// The address bar as state. Tabs are `/tab/<id>`, `/` is the first tab, and the rest are routes (src/routes/).
import { useSyncExternalStore } from 'react';

const CHANGED = 'bena:navigated';

/** How many addresses of this app lie behind the current one. */
const depth = (): number => {
  const state = history.state as { depth?: unknown } | null;
  return typeof state?.depth === 'number' ? state.depth : 0;
};

/** Goes to an address of this app: a path, with a query or a hash if need be. */
export function navigate(to: string, { replace = false } = {}): void {
  if (replace) history.replaceState({ depth: depth() }, '', to);
  else history.pushState({ depth: depth() + 1 }, '', to);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGED));
}

/** Back to where the person was, or to `fallback` when this address was opened directly. */
export function goBack(fallback: string): void {
  if (depth() > 0) history.back();
  else navigate(fallback, { replace: true });
}

const subscribe = (listener: () => void) => {
  const events = [CHANGED, 'popstate', 'hashchange'];
  for (const event of events) window.addEventListener(event, listener);
  return () => {
    for (const event of events) window.removeEventListener(event, listener);
  };
};

/** The current address, kept up to date. */
export function useAddress(): URL {
  return new URL(
    useSyncExternalStore(
      subscribe,
      () => location.href,
      () => 'http://localhost/',
    ),
  );
}

export const tabPath = (tabId: string): string => `/tab/${encodeURIComponent(tabId)}`;

/** The tab an address names, or `null` when it names none. */
export function tabIdOf(pathname: string): string | null {
  const [, id] = /^\/tab\/([^/]+)\/?$/.exec(pathname) ?? [];
  if (id === undefined) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
}
