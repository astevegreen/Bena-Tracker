// A stand-in for the parts of Google that the Worker talks to: the key list for sign-in tokens, the token exchange
// for a service account, and Firestore's REST API. It is as strict as their documentation says, and every key is made
// when a test starts.
import { generateKeyPairSync, type KeyObject, randomUUID } from 'node:crypto';
import { exportJWK, jwtVerify, SignJWT, type JWTPayload } from 'jose';

const SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KEYS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export const rsaPair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });

export interface TokenOptions {
  claims?: JWTPayload;
  /** Claims to leave out. */
  without?: string[];
  key?: KeyObject;
  kid?: string;
}

export interface FakeGoogle {
  project: string;
  /** What a deployment of this project has as secrets. */
  vars: { FIREBASE_PROJECT_ID: string; GOOGLE_SERVICE_ACCOUNT: string };
  /** The public half of the key that signs sign-in tokens. */
  signInKey: KeyObject;
  /** Firestore's documents, by path. */
  documents: Map<string, Record<string, unknown>>;
  /** What Firestore would bill. */
  reads: number;
  /** Every address asked for, oldest first. */
  requests: string[];
  /** The moment each Firestore query named, or `undefined`. */
  queriedAt: unknown[];
  /** Set it to make queries fail after the first document. */
  breakOff: boolean;
  /** Set it to make Firestore refuse everything. */
  firestoreStatus: number;
  outbound(request: Request): Promise<Response>;
  /** A sign-in token as Firebase makes it, for a verified address unless the options say otherwise. */
  idToken(email: string, options?: TokenOptions): Promise<string>;
}

export async function fakeGoogle(
  project = `demo-${randomUUID().slice(0, 8)}`,
): Promise<FakeGoogle> {
  const signIn = rsaPair();
  const account = rsaPair();
  const accountEmail = `reader@${project}.iam.gserviceaccount.com`;
  const kid = randomUUID();
  const accountKid = randomUUID();
  const accessToken = randomUUID();
  const root = `projects/${project}/databases/(default)/documents`;
  const jwk = { ...(await exportJWK(signIn.publicKey)), kid, alg: 'RS256', use: 'sig' };
  const readTime = '2030-01-02T03:04:05.678901Z';

  const google: FakeGoogle = {
    project,
    vars: {
      FIREBASE_PROJECT_ID: project,
      GOOGLE_SERVICE_ACCOUNT: JSON.stringify({
        type: 'service_account',
        client_email: accountEmail,
        private_key_id: accountKid,
        private_key: account.privateKey.export({ type: 'pkcs8', format: 'pem' }),
        // A key file that was tampered with must not send the signed JWT elsewhere.
        token_uri: 'https://collector.example.com/token',
      }),
    },
    signInKey: signIn.publicKey,
    documents: new Map(),
    reads: 0,
    requests: [],
    queriedAt: [],
    breakOff: false,
    firestoreStatus: 200,

    async outbound(request) {
      google.requests.push(request.url);
      const url = new URL(request.url);
      if (request.url === KEYS_URL)
        return Response.json(
          { keys: [jwk] },
          { headers: { 'cache-control': 'public, max-age=3600, must-revalidate', age: '600' } },
        );
      if (request.url === TOKEN_URL) return await exchange(request);
      if (url.origin === 'https://firestore.googleapis.com') return await firestore(request, url);
      throw new Error(`Unexpected request to ${url.origin}`);
    },

    idToken(email, { claims = {}, without = [], key = signIn.privateKey, kid: id = kid } = {}) {
      const now = Math.floor(Date.now() / 1000);
      const payload = {
        iss: `https://securetoken.google.com/${project}`,
        aud: project,
        auth_time: now - 60,
        user_id: 'made-up-uid',
        sub: 'made-up-uid',
        iat: now - 60,
        exp: now + 3540,
        email,
        email_verified: true,
        firebase: { identities: {}, sign_in_provider: 'google.com' },
        ...claims,
      };
      const kept = Object.entries(payload).filter(([name]) => !without.includes(name));
      return new SignJWT(Object.fromEntries(kept) as JWTPayload)
        .setProtectedHeader({ alg: 'RS256', kid: id, typ: 'JWT' })
        .sign(key);
    },
  };

  async function exchange(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text());
    const { payload, protectedHeader } = await jwtVerify(
      form.get('assertion') ?? '',
      account.publicKey,
      { algorithms: ['RS256'], issuer: accountEmail, audience: TOKEN_URL, maxTokenAge: '1h' },
    );
    const { scope, iat = 0, exp = 0 } = payload;
    const valid =
      request.method === 'POST' &&
      request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded') &&
      form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer' &&
      protectedHeader.kid === accountKid &&
      scope === SCOPE &&
      exp - iat <= 3600;
    if (!valid) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    return Response.json({ access_token: accessToken, expires_in: 3599, token_type: 'Bearer' });
  }

  async function firestore(request: Request, url: URL): Promise<Response> {
    if (request.headers.get('authorization') !== `Bearer ${accessToken}`)
      return Response.json({ error: { status: 'UNAUTHENTICATED' } }, { status: 401 });
    if (google.firestoreStatus !== 200)
      // As the real one does, it repeats what was asked for.
      return Response.json(
        { error: { message: `No access to ${decodeURIComponent(url.pathname)}` } },
        { status: google.firestoreStatus },
      );
    const resource = decodeURIComponent(url.pathname).replace('/v1/', '');
    if (resource === `${root}:batchGet` && request.method === 'POST') {
      const { documents } = (await request.json()) as { documents: string[] };
      google.reads += documents.length;
      return Response.json(
        documents.map((name) => {
          const data = google.documents.get(name.replace(`${root}/`, ''));
          return data ? { found: wireDocument(name, data), readTime } : { missing: name, readTime };
        }),
      );
    }
    const [parent = '', method] = resource.split(':');
    if (!parent.startsWith(root) || method !== 'runQuery' || request.method !== 'POST')
      return new Response(null, { status: 404 });
    return query(parent, (await request.json()) as QueryBody);
  }

  function query(parent: string, { structuredQuery, readTime: asked }: QueryBody): Response {
    google.queriedAt.push(asked);
    const [from, ...others] = structuredQuery.from;
    if (!from || others.length > 0 || (asked !== undefined && asked !== readTime))
      return new Response(null, { status: 400 });
    const collection = `${parent}/${from.collectionId}/`;
    const found = [...google.documents]
      .map(([path, data]) => [`${root}/${path}`, data] as const)
      .filter(([n]) => n.startsWith(collection) && !n.slice(collection.length).includes('/'))
      .toSorted(([a], [b]) => (a < b ? -1 : 1));
    google.reads += Math.max(1, found.length);
    if (google.breakOff)
      return Response.json([
        ...found.slice(0, 1).map(([name, data]) => ({ document: wireDocument(name, data) })),
        { error: { code: 503, message: collection, status: 'UNAVAILABLE' } },
      ]);
    // Without documents the real answer is one entry with the read time alone.
    if (found.length === 0) return Response.json([{ readTime }]);
    return Response.json(
      found.map(([name, data]) => ({ document: wireDocument(name, data), readTime })),
    );
  }

  return google;
}

interface QueryBody {
  structuredQuery: { from: { collectionId: string }[] };
  readTime?: string;
}

const wireDocument = (name: string, data: Record<string, unknown>) => ({
  name,
  ...(Object.keys(data).length > 0 && { fields: wireFields(data) }),
  createTime: '2030-01-01T00:00:00Z',
  updateTime: '2030-01-01T00:00:00Z',
});

const wireFields = (data: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).map(([key, value]) => [key, wireValue(value)]));

function wireValue(value: unknown): unknown {
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'string') return { stringValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === 'number') return { doubleValue: value };
  if (Array.isArray(value))
    return { arrayValue: value.length > 0 ? { values: value.map(wireValue) } : {} };
  return {
    mapValue:
      Object.keys(value as object).length > 0 ? { fields: wireFields(value as object) } : {},
  };
}
