import type { Env } from './env.ts';
import type { StoredHousehold } from './lib/household.ts';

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

export interface JobInput {
  env: Env;
  now: Date;
  /**
   * Every household with its data. Read on the first call and shared by all jobs of the run, since each reading costs
   * a read per document: call it only on a day the job has work, and don't change what it returns. Throws
   * `not_configured` when the Worker can't read households.
   */
  households(): Promise<readonly StoredHousehold[]>;
}

/** Work done once a day: one file in `worker/jobs/`. It decides itself whether today is its day. */
export interface WorkerJob {
  id: string;
  run(input: JobInput): Promise<void>;
}
