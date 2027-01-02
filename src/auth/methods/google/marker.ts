// What this device remembers between visits, readable before anything of Firebase is loaded.
import type { ProjectConfig } from './config.ts';

/** About the device's copy of the household. All tabs share it. */
export interface Marker {
  /** Kept, so that the app opens without a connection. */
  config: ProjectConfig;
  /** Who is signed in, and whose the copy is unless it is `stale`. Nobody: a sign-out didn't finish. */
  uid?: string;
  /** The copy may still be that of someone who left. Nobody may see it, and it is deleted at the first chance. */
  stale?: true;
}

const MARKER = 'bena:google';
const REDIRECT = 'bena:google:redirect';

function read<T>(storage: () => Storage, key: string): T | null {
  try {
    return JSON.parse(storage().getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

/** Without storage the app works too, and asks again next time. */
function write(storage: () => Storage, key: string, value: unknown): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    // Nothing was kept, so there is nothing to go on with either.
  }
}

// As functions: with storage turned off, even naming one throws.
const local = () => localStorage;
const session = () => sessionStorage;

export function readMarker(): Marker | null {
  const marker = read<Partial<Marker>>(local, MARKER);
  return marker?.config ? (marker as Marker) : null;
}
/** They signed out, and something of it may still be left to do. */
export const isSignOut = (marker: Marker | null) => marker !== null && !marker.uid;
export const writeMarker = (marker: Marker) => write(local, MARKER, marker);

/** The copy is gone. Someone may have signed in from another tab meanwhile, and then the marker is theirs. */
export function dropMarker(): void {
  if (!readMarker()?.uid) write(local, MARKER, null);
}

/** Set while this tab is at Google's page. Other tabs must not take the answer for theirs, nor does Firebase. */
export const readRedirect = () => read<ProjectConfig>(session, REDIRECT);
export const writeRedirect = (config: ProjectConfig | null) => write(session, REDIRECT, config);
