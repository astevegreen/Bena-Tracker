import type { Env } from './env.ts';

/** One concern of the Worker: one file in `worker/routes/`. */
export interface WorkerRoute {
  id: string;
  /**
   * Addresses it answers. One ending in a slash gets everything below it; any other gets itself and everything
   * below it, so `/api/capture` is not `/api/captures`.
   */
  paths: readonly string[];
  /** A thrown `ServiceError` becomes its JSON answer; anything else thrown becomes a plain 503. */
  handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>;
}

/** Work done once a day: one file in `worker/jobs/`. It decides itself whether today is its day. */
export interface WorkerJob {
  id: string;
  run(input: { env: Env; now: Date }): Promise<void>;
}
