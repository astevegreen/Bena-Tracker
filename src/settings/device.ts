// Which steps to show first. Only a guess from what the browser says, so every screen offers the others too.
import { isApplePhone } from '../mounts/push_device/support.ts';

export type Device = 'android' | 'iphone' | 'mac' | 'other';

export function device(): Device {
  if (isApplePhone()) return 'iphone';
  if (/Android/.test(navigator.userAgent)) return 'android';
  return navigator.userAgent.includes('Macintosh') ? 'mac' : 'other';
}
