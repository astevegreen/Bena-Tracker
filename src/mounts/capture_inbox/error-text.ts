// Why something that needs the Worker didn't work, in words for the member.
import type { ServiceError } from '../../shared/api/index.ts';

export function errorText(error: ServiceError, what: string): string {
  switch (error.code) {
    case 'offline':
      return `${what} needs a connection. Try again when you are online.`;
    case 'not_configured':
      return 'Quick capture isn’t set up on this copy of the app.';
    case 'unauthenticated':
      return 'Sign in again to use quick capture.';
    default:
      return `${what} can’t be reached right now. Try again later.`;
  }
}
