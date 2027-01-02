import { ServiceError } from '../../src/shared/api/index.ts';
import { discardRest } from '../lib/body.ts';
import { firebaseProject } from '../lib/firestore-rest.ts';
import { notSetUp } from '../lib/respond.ts';
import type { WorkerRoute } from '../types.ts';

const SETTINGS = '/__/firebase/init.json';

/** What the sign-in pages need to know. Above all no cookie and no token of this app. */
const REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'user-agent',
];

/**
 * - the encoding and length of a body that the runtime has already unpacked
 * - what speaks for the whole address, which is this app's and not Google's: cookies (the pages set none), and
 *   orders to browsers about HTTPS and about other ports
 */
const DROPPED_RESPONSE_HEADERS = [
  'alt-svc',
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'set-cookie',
  'strict-transport-security',
  'transfer-encoding',
  'vary',
];

/**
 * Serves the sign-in provider's pages from this app's own address, so sign-in also works from a phone's home screen,
 * where browsers keep two addresses' storage apart. Firebase asks for exactly this ("proxy auth requests"):
 * https://firebase.google.com/docs/auth/web/redirect-best-practices
 *
 * The only host it ever asks is the configured project's own, and it never sends a browser anywhere else.
 */
export const authProxyRoute: WorkerRoute = {
  id: 'auth-proxy',
  paths: ['/__/auth/', '/__/firebase/'],
  handle: async (request, env) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/__/firebase/') && url.pathname !== SETTINGS)
      throw new ServiceError('not_found', 'There is nothing at this address.');
    const isPost = request.method === 'POST' && url.pathname !== SETTINGS;
    if (!isPost && request.method !== 'GET' && request.method !== 'HEAD') {
      await discardRest(request.body);
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD, POST' } });
    }

    const upstream = new URL(
      `https://${firebaseProject(env, 'Sign-in')}.firebaseapp.com${url.pathname}${url.search}`,
    );
    const headers = new Headers();
    for (const name of REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const response = await fetch(upstream, {
      method: request.method,
      headers,
      body: isPost ? request.body : null,
      redirect: 'manual',
    }).catch(() => {
      // Without the cause: the address can hold a sign-in code.
      throw new ServiceError('unavailable', 'The sign-in pages could not be reached.');
    });
    // Firebase has this file only once its Hosting is set up: docs/deploy.md.
    if (url.pathname === SETTINGS && response.status === 404) throw notSetUp('Sign-in');

    const answer = new Response(response.body, response);
    for (const name of DROPPED_RESPONSE_HEADERS) answer.headers.delete(name);
    answer.headers.set('x-content-type-options', 'nosniff');
    const location = response.headers.get('location');
    if (location !== null)
      answer.headers.set('location', ownAddress(location, upstream, url.origin));
    return answer;
  },
};

/** The same place on this app's address. A redirect to any other host is refused. */
function ownAddress(location: string, upstream: URL, origin: string): string {
  const target = URL.canParse(location, upstream) ? new URL(location, upstream) : null;
  if (target?.origin !== upstream.origin)
    throw new ServiceError('unavailable', 'The sign-in pages gave an unexpected answer.');
  return `${origin}${target.pathname}${target.search}${target.hash}`;
}
