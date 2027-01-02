// What this browser can do about push messages, asked each time: a person can change it in the settings meanwhile.

/**
 * `needs-install`: an iPhone or iPad delivers messages only to an app on the Home Screen. `ready` doesn't say that
 * permission was given.
 */
export type PushSupport = 'ready' | 'blocked' | 'needs-install' | 'unsupported';

/** An iPhone or iPad. */
export const isApplePhone = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  // An iPad says that it is a Mac, and no Mac has a touch screen.
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

const isInstalled = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches === true;

export function pushSupport(): PushSupport {
  // Before the rest: in a Safari tab the other things are simply missing.
  if (isApplePhone() && !isInstalled()) return 'needs-install';
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission === 'denied' ? 'blocked' : 'ready';
}

export const isAllowed = (): boolean =>
  'Notification' in window && Notification.permission === 'granted';
