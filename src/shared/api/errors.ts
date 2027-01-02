// The error body every Worker route answers with, and the codes the app acts on.

export type ServiceErrorCode =
  /** No valid sign-in, or the capture token is unknown. */
  | 'unauthenticated'
  /** Signed in, but not a member of this household. */
  | 'forbidden'
  | 'invalid'
  | 'not_found'
  /** The inbox is full, or today's AI calls are used up. */
  | 'limit_reached'
  /** This deployment doesn't have the feature set up, such as AI without a key. */
  | 'not_configured'
  | 'unavailable'
  /** The request never left the device. Only the app's own client reports it. */
  | 'offline';

export interface ServiceErrorBody {
  error: { code: ServiceErrorCode; message: string };
}

export const SERVICE_ERROR_STATUS: Record<Exclude<ServiceErrorCode, 'offline'>, number> = {
  unauthenticated: 401,
  forbidden: 403,
  invalid: 400,
  not_found: 404,
  limit_reached: 429,
  not_configured: 501,
  unavailable: 503,
};

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
  }
}
