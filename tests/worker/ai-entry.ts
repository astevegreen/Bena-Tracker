// The Worker as it is, with two addresses more for tests: one runs SQL on the test's own database, and one counts a
// call at a moment of the test's choosing.
import type { Env } from '../../worker/env.ts';
import worker from '../../worker/index.ts';
import { type AiPool, countAiCall } from '../../worker/lib/ai-limits.ts';
import type { AllowlistEntry } from '../../worker/lib/household.ts';
import { errorResponse } from '../../worker/lib/respond.ts';

// Nothing but the handler is exported: a module with a text among its exports makes the local runtime hang.
export default {
  ...worker,
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/test-sql') {
      const { sql, values } = await request.json<{ sql: string; values: unknown[] }>();
      const { results } = await env.DB.prepare(sql)
        .bind(...values)
        .all();
      return Response.json(results);
    }
    if (pathname === '/api/test-count') {
      const { pool, member, at } = await request.json<{
        pool: AiPool;
        member: AllowlistEntry;
        at: string;
      }>();
      try {
        await countAiCall(env, pool, member, new Date(at));
        return new Response(null, { status: 204 });
      } catch (error) {
        return errorResponse(error);
      }
    }
    return await worker.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
