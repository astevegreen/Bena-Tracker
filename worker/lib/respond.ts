import {
  SERVICE_ERROR_STATUS,
  ServiceError,
  type ServiceErrorBody,
} from '../../src/shared/api/index.ts';

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: HEADERS });

/** For calls that return nothing. */
export const noContent = (): Response => new Response(null, { status: 204, headers: HEADERS });

/** An expected error keeps its message. Any other is only logged: its text could hold private data. */
export function errorResponse(error: unknown): Response {
  const known = error instanceof ServiceError && error.code !== 'offline';
  if (!known) console.error(error);
  const code = known ? (error.code as keyof typeof SERVICE_ERROR_STATUS) : 'unavailable';
  const message = known ? error.message : 'Something went wrong.';
  const body: ServiceErrorBody = { error: { code, message } };
  return json(body, SERVICE_ERROR_STATUS[code]);
}

/** What a route answers until it is built. */
export const notBuilt = (what: string): ServiceError =>
  new ServiceError('not_configured', `${what} is not available yet.`);

/** What a feature answers when the deployment lacks the secrets it needs (`docs/deploy.md`). */
export const notSetUp = (what: string): ServiceError =>
  new ServiceError('not_configured', `${what} is not set up on this deployment.`);
