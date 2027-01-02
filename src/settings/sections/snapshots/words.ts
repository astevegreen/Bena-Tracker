// What the weekly snapshots block says when something fails, and how it writes a date and a size.
import { ServiceError, type ServiceErrorCode } from '../../../shared/api/index.ts';
import type { IsoInstant, TimeZone } from '../../../shared/domain/index.ts';

export type Doing = 'list' | 'fetch';

const OFFLINE: Record<Doing, string> = {
  list: 'You’re offline, so the list can’t be fetched. Connect and try again.',
  fetch: 'You’re offline, so this snapshot can’t be fetched. Connect and try again.',
};

const UNAVAILABLE: Record<Doing, string> = {
  list: 'The server can’t give the list right now. Try again later.',
  fetch:
    'This snapshot can’t be read: it may be damaged, or the server is having trouble. Try again, or pick another one.',
};

const SAME: Partial<Record<ServiceErrorCode, string>> = {
  unauthenticated: 'Your sign-in has run out. Sign out, sign in and try again.',
  forbidden: 'This account isn’t allowed to read the household’s snapshots.',
  not_configured:
    'This copy of the app has no server set up for weekly snapshots. Export above still makes a backup.',
};

const DEMO = 'The demo has no server, so it keeps no weekly snapshots.';

export const GONE =
  'That snapshot is no longer kept: only the newest ones are. The list has been loaded again.';

/** For a failed call to the server, or anything else that went wrong on the way. */
export function problemWords(error: unknown, doing: Doing, demo: boolean): string {
  const code = error instanceof ServiceError ? error.code : undefined;
  if (code === 'offline') return OFFLINE[doing];
  if (code === 'unavailable') return UNAVAILABLE[doing];
  if (code === 'not_configured' && demo) return DEMO;
  return (code && SAME[code]) || 'Something went wrong. Reload the app and try again.';
}

export const dayOfSnapshot = (takenAt: IsoInstant, timeZone: TimeZone): string =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone }).format(new Date(takenAt));

export function sizeText(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
