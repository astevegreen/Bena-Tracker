// The Worker as it is, with one address more for tests: it runs SQL on the test's own database, to fill it and to
// look at what is stored.
import type { Env } from '../../worker/env.ts';
import worker from '../../worker/index.ts';

// Not exported: a module with a text among its exports makes the local runtime hang at the start.
const SQL_PATH = '/api/test-sql';

export default {
  ...worker,
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== SQL_PATH) return await worker.fetch(request, env, ctx);
    const { sql, values } = await request.json<{ sql: string; values: unknown[] }>();
    const { results } = await env.DB.prepare(sql)
      .bind(...values)
      .all();
    return Response.json(results);
  },
} satisfies ExportedHandler<Env>;
