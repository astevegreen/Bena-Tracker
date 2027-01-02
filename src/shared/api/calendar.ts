// The read-only calendar feed. What it includes is in the member's preferences.
import type { IsoDate } from '../domain/index.ts';

export const CALENDAR_PATHS = {
  /** GET, no sign-in: the token in the address is the credential. */
  feed: (token: string) => `/api/calendar/${token}.ics`,
  /** GET the state, POST makes a new address (the old one stops working), DELETE revokes it. */
  subscription: '/api/calendar-subscription',
} as const;

export interface CalendarSubscription {
  active: boolean;
  createdOn?: IsoDate;
}

/** The only time the address is shown: the Worker keeps a hash of its token. */
export interface NewCalendarSubscription {
  url: string;
}
