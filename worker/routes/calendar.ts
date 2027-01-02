import { CALENDAR_PATHS } from '../../src/shared/api/index.ts';
import type { WorkerRoute } from '../types.ts';
import { notBuilt } from '../lib/respond.ts';

/** The calendar feed and its address. The wire format is in `src/shared/api/calendar.ts`. */
export const calendarRoute: WorkerRoute = {
  id: 'calendar',
  paths: ['/api/calendar/', CALENDAR_PATHS.subscription],
  handle: () => Promise.reject(notBuilt('The calendar feed')),
};
