import { AI_PATHS, type AiStatus } from '../../src/shared/api/index.ts';
import { json, notBuilt } from '../lib/respond.ts';
import type { WorkerRoute } from '../types.ts';

/** Optional AI calls. The wire format is in `src/shared/api/ai.ts`. */
export const aiRoute: WorkerRoute = {
  id: 'ai',
  paths: ['/api/ai/'],
  handle: (request) => {
    if (new URL(request.url).pathname !== AI_PATHS.status) return Promise.reject(notBuilt('AI'));
    const status: AiStatus = { enabled: false };
    return Promise.resolve(json(status));
  },
};
