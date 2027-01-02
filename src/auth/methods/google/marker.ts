// What this device remembers between visits, readable before anything of Firebase is loaded.
import type { ProjectConfig } from './config.ts';

export interface Marker {
  /**
   * - `redirecting`: the person went to Google's page, and may come back with an answer
   * - `open`: someone is signed in
   * - `leaving`: signed out, but the device's copy of the household may still have to be deleted
   */
  state: 'redirecting' | 'open' | 'leaving';
  /** Kept, so that the app opens without a connection. */
  config: ProjectConfig;
  /** Whose copy of the household the device has. Never while `leaving`: that copy is nobody's any more. */
  uid?: string;
}

const KEY = 'bena:google';

export function readMarker(): Marker | null {
  try {
    const marker = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Marker> | null;
    return marker?.state && marker.config ? (marker as Marker) : null;
  } catch {
    return null;
  }
}

/** Without storage the app works too, and asks again next time. */
export function writeMarker(marker: Marker | null): void {
  try {
    if (marker) localStorage.setItem(KEY, JSON.stringify(marker));
    else localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept, so there is nothing to go on with either.
  }
}
