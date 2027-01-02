// The Worker: everything a static page can't do. It only dispatches; each route and job is its own file, and both
// lists are complete, so building one never edits this file.
import { ServiceError } from '../src/shared/api/index.ts';
import type { Env } from './env.ts';
import { calendarBuildJob } from './jobs/calendar-build.ts';
import { digestJob } from './jobs/digest.ts';
import { pruneJob } from './jobs/prune.ts';
import { snapshotJob } from './jobs/snapshot.ts';
import { errorResponse } from './lib/respond.ts';
import { aiRoute } from './routes/ai.ts';
import { authProxyRoute } from './routes/auth-proxy.ts';
import { calendarRoute } from './routes/calendar.ts';
import { captureRoute } from './routes/capture.ts';
import { pushRoute } from './routes/push.ts';
import { snapshotsRoute } from './routes/snapshots.ts';
import type { WorkerJob, WorkerRoute } from './types.ts';

export const ROUTES: readonly WorkerRoute[] = [
  authProxyRoute,
  captureRoute,
  calendarRoute,
  pushRoute,
  snapshotsRoute,
  aiRoute,
];

/** In this order, each after the one before has ended. */
export const JOBS: readonly WorkerJob[] = [snapshotJob, calendarBuildJob, digestJob, pruneJob];

export function routeFor(pathname: string, routes = ROUTES): WorkerRoute | undefined {
  return routes.find((route) =>
    route.paths.some((path) =>
      path.endsWith('/')
        ? pathname.startsWith(path)
        : pathname === path || pathname.startsWith(`${path}/`),
    ),
  );
}

/** Runs every job, whatever the ones before did, then reports the failures, so Cloudflare marks the run failed. */
export async function runJobs(env: Env, now: Date, jobs = JOBS): Promise<void> {
  const failures: unknown[] = [];
  for (const job of jobs) {
    try {
      await job.run({ env, now });
    } catch (error) {
      console.error(`Job ${job.id} failed`, error);
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'Some daily jobs failed');
}

/** A failure of any kind becomes an answer. */
export async function answer(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  routes = ROUTES,
): Promise<Response> {
  try {
    const { pathname } = new URL(request.url);
    const route = routeFor(pathname, routes);
    if (route) return await route.handle(request, env, ctx);
    // wrangler.jsonc sends only these addresses here; any other path is a file, or the app itself.
    if (pathname.startsWith('/api/') || pathname.startsWith('/__/'))
      throw new ServiceError('not_found', 'There is nothing at this address.');
    return await env.ASSETS.fetch(request);
  } catch (error) {
    return errorResponse(error);
  }
}

export default {
  fetch: (request, env, ctx) => answer(request, env, ctx),

  async scheduled(controller, env) {
    await runJobs(env, new Date(controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
