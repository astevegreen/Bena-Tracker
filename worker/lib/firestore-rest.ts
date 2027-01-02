// Reads Firestore over its REST API with the read-only service account. It knows Google's wire format and nothing
// about the household: what the documents mean is in household.ts.
import type { Env } from '../env.ts';
import { notSetUp } from './respond.ts';
import { accessToken } from './service-account.ts';

export interface StoredDocument {
  id: string;
  data: Record<string, unknown>;
}

/** One moment of the database, in Firestore's own spelling. Reads that name the same one fit together. */
export type ReadTime = string;

/** The project in the configuration. Throws `not_configured` without one. */
export function firebaseProject(env: Env, what: string): string {
  const project = env.FIREBASE_PROJECT_ID;
  if (!project) throw notSetUp(what);
  // It becomes part of a host name and a path, so nothing but a project ID gets through.
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) {
    console.error('FIREBASE_PROJECT_ID is not a project ID');
    throw notSetUp(what);
  }
  return project;
}

/**
 * One document, or `null`, with the moment it was read. Costs one read either way. It asks for a batch of one: a
 * single get answers 404 both for a missing document and for a missing database, and only this tells them apart.
 */
export async function getDocument(
  env: Env,
  path: readonly string[],
): Promise<{ document: StoredDocument | null; readTime: ReadTime }> {
  const root = documentsRoot(env);
  const answers = await call<{ found?: WireDocument; missing?: string; readTime?: string }[]>(
    env,
    `${root}:batchGet`,
    { documents: [`${root}/${path.join('/')}`] },
  );
  const answer = answers.find((a) => a.found ?? a.missing);
  if (!answer?.readTime) throw new Error('Firestore sent an answer without a document');
  return { document: answer.found ? decode(answer.found) : null, readTime: answer.readTime };
}

/**
 * Every document of a collection, in the order of their ids. Costs one read for each, and one when there are none.
 * It asks with a query and not with the list method, which sends pages: one request for a collection of any size
 * keeps a daily run within the free plan's 50 outgoing requests.
 */
export async function listDocuments(
  env: Env,
  path: readonly string[],
  readTime?: ReadTime,
): Promise<StoredDocument[]> {
  const parent = [documentsRoot(env), ...path.slice(0, -1).map(encodeURIComponent)].join('/');
  const answers = await call<{ document?: WireDocument; error?: unknown }[]>(
    env,
    `${parent}:runQuery`,
    { structuredQuery: { from: [{ collectionId: path.at(-1) }] }, readTime },
  );
  // The answer is a stream, so a failure can follow documents that were already sent.
  if (answers.some((answer) => answer.error)) throw new Error('Firestore broke off a query');
  return answers.flatMap(({ document }) => (document ? [decode(document)] : []));
}

const documentsRoot = (env: Env) =>
  `projects/${firebaseProject(env, 'Reading the household')}/databases/(default)/documents`;

async function call<T>(env: Env, resource: string, body: unknown): Promise<T> {
  const response = await fetch(`https://firestore.googleapis.com/v1/${resource}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken(env)}` },
    body: JSON.stringify(body),
  });
  // Neither the address nor the answer's text goes into the error: both can name a document, so an email address.
  if (!response.ok) throw new Error(`Firestore answered ${response.status}`);
  return await response.json<T>();
}

interface WireDocument {
  name: string;
  fields?: Record<string, WireValue>;
}

/** Exactly one key, which names the type. */
type WireValue = Record<string, unknown>;

const decode = (document: WireDocument): StoredDocument => ({
  id: document.name.slice(document.name.lastIndexOf('/') + 1),
  data: decodeFields(document.fields),
});

// A daily run decodes thousands of values within a few milliseconds of CPU, so these two build no lists on the way.
// Assigning to any key is safe: Firestore keeps names like `__proto__` for itself.
function decodeFields(fields: Record<string, WireValue> = {}): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const key in fields) data[key] = decodeValue(fields[key] as WireValue);
  return data;
}

/** A value as the domain types hold it: plain JSON, with a timestamp as the text `toISOString` gives. */
export function decodeValue(wire: WireValue): unknown {
  let type: string | undefined;
  for (type in wire) break;
  const value = type === undefined ? undefined : wire[type];
  switch (type) {
    case 'nullValue':
      return null;
    case 'booleanValue':
    case 'stringValue':
      return value;
    // Integers come as text, and so do the doubles that JSON can't write (`NaN`, `Infinity`).
    case 'integerValue':
    case 'doubleValue':
      return Number(value);
    case 'timestampValue':
      return new Date(value as string).toISOString();
    case 'arrayValue':
      return ((value as { values?: WireValue[] }).values ?? []).map(decodeValue);
    case 'mapValue':
      return decodeFields((value as { fields?: Record<string, WireValue> }).fields);
    default:
      // Bytes, places and references: the app stores none.
      throw new Error(`Firestore sent a value of an unknown type (${type ?? 'none'})`);
  }
}
