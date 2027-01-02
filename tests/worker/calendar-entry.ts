// The real Worker, with one more address through which a test reads and clears the database.
import type { Env } from '../../worker/env.ts';
import { json } from '../../worker/lib/respond.ts';
import worker from '../../worker/index.ts';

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
  scheduled: worker.scheduled,
} satisfies ExportedHandler<Env>;
