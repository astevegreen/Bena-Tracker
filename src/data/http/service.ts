// The Worker, over HTTP. It serves the app too, so every path is on the same origin.
import {
  AI_PATHS,
  CALENDAR_PATHS,
  CAPTURE_PATHS,
  PUSH_PATHS,
  SERVICE_ERROR_STATUS,
  SNAPSHOT_PATHS,
  ServiceError,
  type ServiceErrorCode,
} from '../../shared/api/index.ts';
import type { HouseholdService } from '../service.ts';

export interface HttpServiceOptions {
  getIdToken: () => Promise<string>;
  fetch?: typeof fetch;
}

type Method = 'GET' | 'POST' | 'DELETE';

export function createHttpService(options: HttpServiceOptions): HouseholdService {
  // Not `globalThis.fetch` itself: called as another object's method, a browser refuses it.
  const send: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));

  async function request(method: Method, path: string, body?: unknown): Promise<Response> {
    const token = await options.getIdToken().catch((error: unknown) => {
      throw tokenError(error);
    });
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    };
    const response = await send(path, init).catch(() => {
      throw new ServiceError('offline', 'The server could not be reached.');
    });
    if (!response.ok) throw await responseError(response);
    return response;
  }

  async function json<T>(method: Method, path: string, body?: unknown): Promise<T> {
    const response = await request(method, path, body);
    try {
      return (await response.json()) as T;
    } catch {
      throw unexpected(response);
    }
  }

  async function done(method: Method, path: string, body?: unknown): Promise<void> {
    const response = await request(method, path, body);
    // Anything else, such as the app's own page, means no route took the call.
    if (response.status !== 204) throw unexpected(response);
  }

  const inside = (path: string, id: string) => `${path}/${encodeURIComponent(id)}`;

  return {
    captures: {
      list: () => json('GET', CAPTURE_PATHS.inbox),
      resolve: (id, outcome) =>
        done('DELETE', `${inside(CAPTURE_PATHS.inbox, id)}?outcome=${outcome}`),
    },
    captureTokens: {
      list: () => json('GET', CAPTURE_PATHS.tokens),
      create: (label) => json('POST', CAPTURE_PATHS.tokens, { label }),
      revoke: (id) => done('DELETE', inside(CAPTURE_PATHS.tokens, id)),
    },
    calendar: {
      status: () => json('GET', CALENDAR_PATHS.subscription),
      create: () => json('POST', CALENDAR_PATHS.subscription),
      revoke: () => done('DELETE', CALENDAR_PATHS.subscription),
    },
    push: {
      publicKey: () => json('GET', PUSH_PATHS.key),
      register: (subscription) => done('POST', PUSH_PATHS.subscriptions, subscription),
      unregister: (endpoint) => done('DELETE', PUSH_PATHS.subscriptions, { endpoint }),
    },
    snapshots: {
      list: () => json('GET', SNAPSHOT_PATHS.list),
      download: (id) => json('GET', SNAPSHOT_PATHS.one(id)),
    },
    ai: {
      status: () => json('GET', AI_PATHS.status),
      interpretPurchase: (question) => json('POST', AI_PATHS.purchase, question),
      matchCoverage: (question) => json('POST', AI_PATHS.coverage, question),
      discoverDining: (question) => json('POST', AI_PATHS.dining, question),
    },
  };
}

const unexpected = (response: Response) =>
  new ServiceError('unavailable', `The server gave an unexpected answer (${response.status}).`);

async function responseError(response: Response): Promise<ServiceError> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: unknown; message?: unknown };
  } | null;
  const { code, message } = body?.error ?? {};
  return isServerCode(code)
    ? new ServiceError(code, typeof message === 'string' ? message : code)
    : unexpected(response);
}

const isServerCode = (code: unknown): code is Exclude<ServiceErrorCode, 'offline'> =>
  typeof code === 'string' && Object.hasOwn(SERVICE_ERROR_STATUS, code);

/** Renewing a token needs the network too, and being offline must not look like being signed out. */
function tokenError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  return code === 'auth/network-request-failed'
    ? new ServiceError('offline', 'The server could not be reached.')
    : new ServiceError('unauthenticated', 'Sign in again.');
}
