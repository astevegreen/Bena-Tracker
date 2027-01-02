// What a member may ask. Nothing here repeats or logs what was sent.
import { type DiningQuestion, ServiceError } from '../../src/shared/api/index.ts';
import { chunksOf } from './body.ts';

/** Room for the longest valid body with every character escaped. */
const MAX_BODY_BYTES = 16 * 1024;
const MAX_PHRASE = 200;
const MAX_SCENARIO = 500;
const MAX_CITY = 80;
const MAX_PROGRAM = 60;
const MAX_WISH = 200;
/** Far more protections than the catalog has. */
const MAX_RULES = 100;

const invalid = (message: string) => new ServiceError('invalid', message);

/** The text of a body, or `null` when it is longer than `maxBytes`: then the rest isn't read. */
export async function readText(
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
  maxBytes: number,
): Promise<string | null> {
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for await (const chunk of chunks) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** `undefined` for what isn't JSON. The parser's own error quotes the text, so it goes no further than this. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

async function readFields(request: Request): Promise<Record<string, unknown>> {
  const text = await readText(chunksOf(request.body), MAX_BODY_BYTES);
  if (text === null) throw invalid('The request is too large.');
  const body = parseJson(text);
  if (!isRecord(body)) throw invalid('The body must be a JSON object.');
  return body;
}

/** An email address, and a number as long as that of a card, a phone or a booking. No question needs one. */
const IDENTIFIERS = /[^\s@]+@[^\s@]+|\+?\d(?:[ .()-]{0,2}\d){6,}/g;

/** One line of text without identifiers. */
function readLine(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') throw invalid(`"${name}" must be text.`);
  if (value.length > max) throw invalid(`"${name}" is longer than ${max} characters.`);
  const line = value
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .replace(IDENTIFIERS, ' ')
    .replace(/ +/g, ' ')
    .trim();
  if (!line) throw invalid(`"${name}" is missing.`);
  return line;
}

export async function readPurchase(request: Request): Promise<string> {
  const { phrase } = await readFields(request);
  return readLine(phrase, 'phrase', MAX_PHRASE);
}

export async function readCoverage(
  request: Request,
): Promise<{ scenario: string; ruleIds: string[] }> {
  const { scenario, ruleIds } = await readFields(request);
  if (!Array.isArray(ruleIds) || ruleIds.length === 0 || ruleIds.length > MAX_RULES)
    throw invalid(`"ruleIds" must be a list of 1 to ${MAX_RULES} ids.`);
  if (!ruleIds.every((id): id is string => typeof id === 'string'))
    throw invalid('"ruleIds" must hold text.');
  return { scenario: readLine(scenario, 'scenario', MAX_SCENARIO), ruleIds: [...new Set(ruleIds)] };
}

export async function readDining(request: Request): Promise<DiningQuestion> {
  const { city, program, wish } = await readFields(request);
  // A field that the app sends empty wasn't filled in.
  const given = (value: unknown) => value !== undefined && value !== null && value !== '';
  return {
    city: readLine(city, 'city', MAX_CITY),
    ...(given(program) && { program: readLine(program, 'program', MAX_PROGRAM) }),
    ...(given(wish) && { wish: readLine(wish, 'wish', MAX_WISH) }),
  };
}
