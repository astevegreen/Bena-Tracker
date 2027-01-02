import { CAPTURE_PATHS, type CaptureOutcome, ServiceError } from '../../src/shared/api/index.ts';
import type { Env } from '../env.ts';
import { requireMember } from '../lib/auth.ts';
import { addCapture, listCaptures, resolveCapture } from '../lib/capture-inbox.ts';
import { readCapture, readLabel } from '../lib/capture-input.ts';
import {
  createCaptureToken,
  listCaptureTokens,
  requireCaptureToken,
  revokeCaptureToken,
} from '../lib/capture-tokens.ts';
import { json, noContent } from '../lib/respond.ts';
import type { WorkerRoute } from '../types.ts';

type Handler = (request: Request, env: Env, id: string) => Promise<Response>;

/** By method and address, where `<id>` is an id that this Worker made. */
const HANDLERS: Readonly<Record<string, Handler>> = {
  /** From a phone. The answer is the same for every purchase taken, so a token reads nothing back. */
  [`POST ${CAPTURE_PATHS.post}`]: async (request, env) => {
    const now = new Date();
    const tokenId = await requireCaptureToken(request, env, now);
    await addCapture(env, tokenId, await readCapture(request, now));
    return noContent();
  },

  [`GET ${CAPTURE_PATHS.inbox}`]: async (request, env) =>
    json(await listCaptures(env, await requireMember(request, env))),

  [`DELETE ${CAPTURE_PATHS.inbox}/<id>`]: async (request, env, id) => {
    const member = await requireMember(request, env);
    const outcome = new URL(request.url).searchParams.get('outcome');
    if (!isOutcome(outcome))
      throw new ServiceError('invalid', '"outcome" must be confirmed or dismissed.');
    await resolveCapture(env, member, id, outcome, new Date());
    return noContent();
  },

  [`GET ${CAPTURE_PATHS.tokens}`]: async (request, env) =>
    json(await listCaptureTokens(env, await requireMember(request, env))),

  [`POST ${CAPTURE_PATHS.tokens}`]: async (request, env) => {
    const member = await requireMember(request, env);
    return json(await createCaptureToken(env, member, await readLabel(request), new Date()));
  },

  [`DELETE ${CAPTURE_PATHS.tokens}/<id>`]: async (request, env, id) => {
    await revokeCaptureToken(env, await requireMember(request, env), id);
    return noContent();
  },
};

const isOutcome = (value: string | null): value is CaptureOutcome =>
  value === 'confirmed' || value === 'dismissed';

/** As `crypto.randomUUID` writes it. */
const ID = /(?<=\/)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The capture inbox and its tokens. The wire format is in `src/shared/api/capture.ts`. */
export const captureRoute: WorkerRoute = {
  id: 'capture',
  paths: [CAPTURE_PATHS.post, CAPTURE_PATHS.inbox, CAPTURE_PATHS.tokens],
  handle: async (request, env) => {
    const { pathname } = new URL(request.url);
    const handler = HANDLERS[`${request.method} ${pathname.replace(ID, '<id>')}`];
    if (!handler) throw new ServiceError('not_found', 'There is nothing at this address.');
    return await handler(request, env, ID.exec(pathname)?.[0] ?? '');
  },
};
