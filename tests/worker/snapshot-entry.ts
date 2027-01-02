// The real Worker, plus two addresses for the snapshot tests: one runs SQL on its database, so a test can look at
// what is stored and break it, and one gives a household as the Worker reads it.
import worker from '../../worker/index.ts';
import type { Env } from '../../worker/env.ts';
import { readHousehold } from '../../worker/lib/household.ts';

export default {
  ...worker,
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/test/sql') {
      const { sql, values } = await request.json<{ sql: string; values: unknown[] }>();
      const { results } = await env.DB.prepare(sql)
        .bind(...values)
        .all();
      return Response.json(results);
    }
    if (pathname === '/api/test/household')
      return Response.json(await readHousehold(env, await request.json<string>()));
    return await worker.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
