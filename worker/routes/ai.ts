import {
  AI_PATHS,
  type AiStatus,
  type CoverageAnswer,
  ServiceError,
} from '../../src/shared/api/index.ts';
import type { Catalog } from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';
import { rankCategories, rankRules } from '../lib/ai-decisions.ts';
import { discoverDining } from '../lib/ai-dining.ts';
import { readCoverage, readDining, readPurchase } from '../lib/ai-input.ts';
import { countAiCall, countSearches } from '../lib/ai-limits.ts';
import { requireMember, type SignedInMember } from '../lib/auth.ts';
import { loadCatalog } from '../lib/catalog.ts';
import { json, notSetUp } from '../lib/respond.ts';
import type { WorkerRoute } from '../types.ts';

/** Each takes one call from the day as late as it can: when nothing but Google's answer is missing. */
type Ask = (request: Request, env: Env, key: string, member: SignedInMember) => Promise<unknown>;

const purchase: Ask = async (request, env, key, member) => {
  const phrase = await readPurchase(request);
  const { categories } = await publicFacts(env);
  await countAiCall(env, 'decision', member, new Date());
  return await rankCategories(key, phrase, categories);
};

const coverage: Ask = async (request, env, key, member) => {
  const { scenario, ruleIds } = await readCoverage(request);
  const { protections } = await publicFacts(env);
  // An app from before an update may name a rule that is gone.
  const rules = ruleIds.flatMap((id) => {
    const rule = Object.hasOwn(protections, id) ? protections[id] : undefined;
    return rule ? [rule] : [];
  });
  const nothing: CoverageAnswer = { rules: [] };
  if (rules.length === 0) return nothing;
  await countAiCall(env, 'decision', member, new Date());
  return await rankRules(key, scenario, rules);
};

const dining: Ask = async (request, env, key, member) => {
  const question = await readDining(request);
  const now = new Date();
  await countAiCall(env, 'dining', member, now);
  return await discoverDining(key, question, (searches) =>
    countSearches(env, member, now, searches),
  );
};

/** Neither key ever stands in for the other: one can't cost anything, and the other can. */
const freeKey = (env: Env) => env.GEMINI_API_KEY?.trim();
const billedKey = (env: Env) => env.GEMINI_SEARCH_API_KEY?.trim();

const QUESTIONS: Readonly<
  Record<string, { name: string; key: (env: Env) => string | undefined; ask: Ask }>
> = {
  [AI_PATHS.purchase]: { name: 'AI', key: freeKey, ask: purchase },
  [AI_PATHS.coverage]: { name: 'AI', key: freeKey, ask: coverage },
  [AI_PATHS.dining]: { name: 'Dining search', key: billedKey, ask: dining },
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

/** Optional AI calls. The wire format is in `src/shared/api/ai.ts`. */
export const aiRoute: WorkerRoute = {
  id: 'ai',
  paths: ['/api/ai/'],
  handle: async (request, env) => {
    const { pathname } = new URL(request.url);
    if (pathname === AI_PATHS.status && request.method === 'GET') {
      const status: AiStatus = { enabled: Boolean(freeKey(env)), dining: Boolean(billedKey(env)) };
      return json(status);
    }
    const question =
      request.method === 'POST' && Object.hasOwn(QUESTIONS, pathname)
        ? QUESTIONS[pathname]
        : undefined;
    if (!question) throw new ServiceError('not_found', 'There is nothing at this address.');
    const key = question.key(env);
    // First, so that a deployment without a key never asks anyone anything.
    if (!key) throw notSetUp(question.name);
    const member = await requireMember(request, env);
    return json(await question.ask(request, env, key, member));
  },
};
