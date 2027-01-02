import {
  AI_PATHS,
  type AiStatus,
  type CoverageAnswer,
  ServiceError,
} from '../../src/shared/api/index.ts';
import type { Catalog } from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';
import { rankCategories, rankRules } from '../lib/ai-decisions.ts';
import { readCoverage, readPurchase } from '../lib/ai-input.ts';
import { countAiCall } from '../lib/ai-limits.ts';
import { requireMember, type SignedInMember } from '../lib/auth.ts';
import { loadCatalog } from '../lib/catalog.ts';
import { json, notSetUp } from '../lib/respond.ts';
import type { WorkerRoute } from '../types.ts';

type Ask = (
  request: Request,
  env: Env,
  key: string,
  /** Takes one call from today's. To be called last, when nothing but Google's answer is missing. */
  count: () => Promise<void>,
) => Promise<unknown>;

const ASK: Readonly<Record<string, Ask>> = {
  [AI_PATHS.purchase]: async (request, env, key, count) => {
    const phrase = await readPurchase(request);
    const { categories } = await publicFacts(env);
    await count();
    return await rankCategories(key, phrase, categories);
  },

  [AI_PATHS.coverage]: async (request, env, key, count) => {
    const { scenario, ruleIds } = await readCoverage(request);
    const { protections } = await publicFacts(env);
    // An app from before an update may name a rule that is gone.
    const rules = ruleIds.flatMap((id) => {
      const rule = Object.hasOwn(protections, id) ? protections[id] : undefined;
      return rule ? [rule] : [];
    });
    const nothing: CoverageAnswer = { rules: [] };
    if (rules.length === 0) return nothing;
    await count();
    return await rankRules(key, scenario, rules);
  },
};

let facts: Pick<Catalog, 'categories' | 'protections'> | undefined;

/** The part of the catalog that questions are made of. Per isolate: a new build starts new isolates. */
async function publicFacts(env: Env) {
  if (!facts) {
    const { categories, protections } = await loadCatalog(env);
    facts = { categories, protections };
  }
  return facts;
}

const countFor = (env: Env, member: SignedInMember) => () =>
  countAiCall(env, 'decision', member, new Date());

/** Optional AI calls. The wire format is in `src/shared/api/ai.ts`. */
export const aiRoute: WorkerRoute = {
  id: 'ai',
  paths: ['/api/ai/'],
  handle: async (request, env) => {
    const { pathname } = new URL(request.url);
    const key = env.GEMINI_API_KEY?.trim();
    if (pathname === AI_PATHS.status && request.method === 'GET') {
      const status: AiStatus = { enabled: Boolean(key) };
      return json(status);
    }
    // Google searches the web for an API only on a project that pays, and nothing here may cost money. So no key turns
    // this on: https://aistudio.google.com/docs/pricing
    if (pathname === AI_PATHS.dining && request.method === 'POST') throw notSetUp('Dining search');
    const ask =
      request.method === 'POST' && Object.hasOwn(ASK, pathname) ? ASK[pathname] : undefined;
    if (!ask) throw new ServiceError('not_found', 'There is nothing at this address.');
    // First, so that a deployment without a key never asks anyone anything.
    if (!key) throw notSetUp('AI');
    const member = await requireMember(request, env);
    return json(await ask(request, env, key, countFor(env, member)));
  },
};
