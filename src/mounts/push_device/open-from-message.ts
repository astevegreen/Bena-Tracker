// A tap on a message while the app is open: the service worker brings the window forward and says where to go, so
// the app moves there without loading again.
import { navigate } from '../../app/router.ts';

/** The service worker sends this type (src/pwa/sw/push-messages.ts). */
const OPEN = 'bena:open';

/** Returns the way to stop. */
export function openFromMessages(): () => void {
  if (!('serviceWorker' in navigator)) return () => undefined;
  const container = navigator.serviceWorker;

  const onMessage = (event: Event) => {
    const data = (event as MessageEvent<{ type?: unknown; url?: unknown } | null>).data;
    if (data?.type !== OPEN || typeof data.url !== 'string') return;
    let target: URL;
    try {
      // `URL.parse` is newer than some phones that receive messages.
      target = new URL(data.url, location.origin);
    } catch {
      return;
    }
    if (target.origin !== location.origin) return;
    const path = `${target.pathname}${target.search}${target.hash}`;
    if (path !== `${location.pathname}${location.search}${location.hash}`) navigate(path);
  };

  container.addEventListener('message', onMessage);
  // Needed by a listener added this way, once the page has loaded.
  container.startMessages?.();
  return () => container.removeEventListener('message', onMessage);
}
