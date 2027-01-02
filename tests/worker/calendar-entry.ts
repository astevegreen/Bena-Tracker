// The real Worker, with one more address through which a test reads and clears the database, and a daily run without
// the snapshot job. That one reads every household every day, which would hide what the other jobs read.
import type { Env } from '../../worker/env.ts';
import { json } from '../../worker/lib/respond.ts';
import worker, { JOBS, runJobs } from '../../worker/index.ts';

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== '/api/test-only/sql')
      return await worker.fetch(request, env, ctx);
    const [sql, ...values] = await request.json<[string, ...unknown[]]>();
    return json(
      (
        await env.DB.prepare(sql)
          .bind(...values)
          .all()
      ).results,
    );
  },
  async scheduled(controller, env) {
    const jobs = JOBS.filter(({ id }) => id !== 'snapshot');
    await runJobs(env, new Date(controller.scheduledTime), jobs);
  },
} satisfies ExportedHandler<Env>;
