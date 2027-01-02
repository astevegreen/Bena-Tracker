import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Env } from '../../worker/env.ts';
import { type FakeGoogle, fakeGoogle, rsaPair, type TokenOptions } from './google.ts';
import { startTestWorker, type TestWorker } from './harness.ts';

const ANA = 'ana@example.com';
const now = () => Math.floor(Date.now() / 1000);
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function allow(google: FakeGoogle) {
  google.documents.set(`allowlist/${ANA}`, { householdId: 'home', memberId: 'ana' });
  google.documents.set('allowlist/typo@example.com', { householdId: 'home', memberID: 'typo' });
}

/** As in a new isolate: the module remembers nothing. */
async function freshRequireMember() {
  vi.resetModules();
  return (await import('../../worker/lib/auth.ts')).requireMember;
}

const signedIn = (token: string) =>
  new Request('https://app.example.com/api/x', { headers: { authorization: `Bearer ${token}` } });

const answerWith = (google: FakeGoogle) => {
  vi.stubGlobal('fetch', (input: RequestInfo, init?: RequestInit) =>
    google.outbound(new Request(input, init)),
  );
};

describe('in the local runtime', () => {
  let google: FakeGoogle;
  let worker: TestWorker;
  /** Everything secret that was sent, to look for it in the answers and the log. */
  const sent: string[] = [];
  const answers: string[] = [];

  beforeAll(async () => {
    google = await fakeGoogle();
    allow(google);
    worker = await startTestWorker({
      main: 'tests/worker/lib-entry.ts',
      vars: google.vars,
      outbound: google.outbound,
    });
  });

  afterAll(async () => {
    await worker?.stop();
  });

  const ask = async (token?: string, scheme = 'Bearer') => {
    const headers = token === undefined ? {} : { authorization: `${scheme} ${token}` };
    if (token) sent.push(token);
    const response = await worker.fetch('/api/requireMember', { headers });
    const text = await response.text();
    answers.push(text);
    return { status: response.status, body: JSON.parse(text) as unknown };
  };
  const refusal = (code: string) => ({ body: { error: { code } } });

  test('a member is let in, as the allowlist names them', async () => {
    expect(await ask(await google.idToken(ANA))).toEqual({
      status: 200,
      body: { result: { uid: 'made-up-uid', householdId: 'home', memberId: 'ana' } },
    });
  });

  test('however their address is spelled', async () => {
    expect(await ask(await google.idToken('Ana@Example.COM'))).toMatchObject({ status: 200 });
  });

  test('without a token: sign in first', async () => {
    const wanted = { status: 401, ...refusal('unauthenticated') };
    expect(await ask()).toMatchObject(wanted);
    expect(await ask('')).toMatchObject(wanted);
    expect(await ask('not-a-token')).toMatchObject(wanted);
    expect(await ask(await google.idToken(ANA), 'Basic')).toMatchObject(wanted);
  });

  // Each differs from a good token in one thing.
  const other = rsaPair();
  const hostile: [string, TokenOptions | (() => TokenOptions)][] = [
    ['of another project', { claims: { aud: 'another-project' } }],
    ['of another issuer', { claims: { iss: 'https://securetoken.google.com/another-project' } }],
    ["straight from Google, not Firebase's", { claims: { iss: 'https://accounts.google.com' } }],
    ['that has expired', () => ({ claims: { iat: now() - 3700, exp: now() - 100 } })],
    ['that claims to live longer than an hour', () => ({ claims: { iat: now() - 7200 } })],
    ['without an end', { without: ['exp'] }],
    ['without a start', { without: ['iat'] }],
    ['from the future', () => ({ claims: { iat: now() + 300 } })],
    ['for a sign-in in the future', () => ({ claims: { auth_time: now() + 300 } })],
    ['without a sign-in time', { without: ['auth_time'] }],
    ['without an account', { without: ['sub'] }],
    ['with an empty account', { claims: { sub: '' } }],
    ['signed with another key', { key: other.privateKey }],
    ['signed with a key Google does not list', { key: other.privateKey, kid: 'unknown' }],
    ['with an unverified address', { claims: { email_verified: false } }],
    ['with a verification that is only text', { claims: { email_verified: 'true' } }],
    ['that says nothing about verification', { without: ['email_verified'] }],
    ['without an address', { without: ['email'] }],
  ];
  test.each(hostile)('a token %s is refused', async (_what, options) => {
    const token = await google.idToken(ANA, typeof options === 'function' ? options() : options);
    expect(await ask(token)).toMatchObject({ status: 401, ...refusal('unauthenticated') });
  });

  test('a token without a signature is refused', async () => {
    const [header = '', payload = '', signature = ''] = (await google.idToken(ANA)).split('.');
    const { kid } = JSON.parse(Buffer.from(header, 'base64url').toString()) as { kid: string };
    for (const alg of ['none', 'None', 'RS256']) {
      const token = `${encode({ alg, kid, typ: 'JWT' })}.${payload}.`;
      expect(await ask(token)).toMatchObject({ status: 401, ...refusal('unauthenticated') });
    }
    const unsigned = `${encode({ alg: 'none', kid, typ: 'JWT' })}.${payload}.${signature}`;
    expect(await ask(unsigned)).toMatchObject({ status: 401 });
  });

  test('a token signed with the public key as a shared secret is refused', async () => {
    const [header = '', payload = ''] = (await google.idToken(ANA)).split('.');
    const { kid } = JSON.parse(Buffer.from(header, 'base64url').toString()) as { kid: string };
    const pem = google.signInKey.export({ type: 'spki', format: 'pem' });
    const text = `${encode({ alg: 'HS256', kid, typ: 'JWT' })}.${payload}`;
    const token = `${text}.${createHmac('sha256', pem).update(text).digest('base64url')}`;
    expect(await ask(token)).toMatchObject({ status: 401, ...refusal('unauthenticated') });
  });

  test('a token whose content was changed is refused', async () => {
    const [header, , signature] = (await google.idToken('someone@example.com')).split('.');
    const [, payload] = (await google.idToken(ANA)).split('.');
    expect(await ask(`${header}.${payload}.${signature}`)).toMatchObject({ status: 401 });
  });

  test.each([
    ['not on the list', 'stranger@example.com'],
    // A list entry with a mistake in it opens nothing.
    ['whose entry names no member', 'typo@example.com'],
    // K here is the Kelvin sign, which lower-cases to a plain k in many programs.
    ['that only looks like a listed one', 'ana@example.com\u212A'],
    ['that would name another document', `x/y/${ANA}`],
  ])('a verified address %s is forbidden', async (_what, email) => {
    expect(await ask(await google.idToken(email))).toMatchObject({
      status: 403,
      ...refusal('forbidden'),
    });
  });

  test('the allowlist out of reach is no refusal', async () => {
    google.firestoreStatus = 403;
    expect(await ask(await google.idToken('someone-new@example.com'))).toMatchObject({
      status: 503,
      ...refusal('unavailable'),
    });
    google.firestoreStatus = 200;
  });

  test('no address and no token is in any answer or in the log', () => {
    expect(worker.logs()).toContain('Firestore answered 403');
    expect(sent.length).toBeGreaterThan(20);
    for (const text of [worker.logs(), ...answers]) {
      expect(text).not.toContain('@');
      for (const token of sent) expect(text).not.toContain(token);
    }
  });
});

describe('what it remembers', () => {
  let google: FakeGoogle;
  let requireMember: Awaited<ReturnType<typeof freshRequireMember>>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    google = await fakeGoogle();
    allow(google);
    answerWith(google);
    requireMember = await freshRequireMember();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const ask = async (email = ANA) =>
    await requireMember(signedIn(await google.idToken(email)), google.vars as unknown as Env);
  const asked = (part: string) => google.requests.filter((url) => url.includes(part)).length;
  const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

  test('a second request within a minute asks Google nothing', async () => {
    await ask();
    const before = google.requests.length;
    later(59);
    await ask();
    expect(google.requests).toHaveLength(before);
    expect(google.reads).toBe(1);
  });

  test('a member taken off the list is out within a minute', async () => {
    await ask();
    google.documents.delete(`allowlist/${ANA}`);
    later(61);
    await expect(ask()).rejects.toMatchObject({ code: 'forbidden' });
  });

  test('a stranger who keeps asking costs one read a minute', async () => {
    for (let i = 0; i < 5; i++)
      await expect(ask('stranger@example.com')).rejects.toMatchObject({ code: 'forbidden' });
    expect(google.reads).toBe(1);
  });

  test('it forgets the oldest of more than 200 addresses, so strangers cannot fill the memory', async () => {
    await ask();
    for (let n = 0; n < 200; n++)
      await expect(ask(`stranger-${n}@example.com`)).rejects.toMatchObject({ code: 'forbidden' });
    expect(google.reads).toBe(201);
    await ask();
    expect(google.reads).toBe(202);
  });

  test("Google's keys are kept for as long as its answer says, less its age", async () => {
    await ask();
    later(2990);
    await ask();
    expect(asked('/jwk/')).toBe(1);
    later(20);
    await ask();
    expect(asked('/jwk/')).toBe(2);
  });

  test('the access token is renewed before it ends', async () => {
    await ask();
    later(3200);
    await ask();
    expect(asked('/token')).toBe(1);
    later(200);
    await ask();
    expect(asked('/token')).toBe(2);
  });

  test('keys that could not be fetched are no reason to sign in again', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 500 })));
    await expect(ask()).rejects.toThrow("Google's sign-in keys answered 500");
  });
});

describe('without configuration', () => {
  test.each([
    ['no project', undefined],
    ['a project that would name another host', 'example.com/x?'],
    ['a project with a path', '../elsewhere'],
  ])('%s: not set up', async (_what, project) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = { FIREBASE_PROJECT_ID: project } as unknown as Env;
    const requireMember = await freshRequireMember();
    await expect(requireMember(signedIn('a.b.c'), env)).rejects.toMatchObject({
      code: 'not_configured',
    });
    log.mockRestore();
  });

  test('no service account: not set up, for a good token too', async () => {
    const google = await fakeGoogle();
    answerWith(google);
    const env = { FIREBASE_PROJECT_ID: google.project } as unknown as Env;
    const requireMember = await freshRequireMember();
    await expect(requireMember(signedIn(await google.idToken(ANA)), env)).rejects.toMatchObject({
      code: 'not_configured',
    });
    vi.unstubAllGlobals();
  });
});
