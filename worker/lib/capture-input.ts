// What may come in from the internet for quick capture. Nothing here repeats or logs what was sent.
import { type CaptureRequest, MAX_TOKEN_LABEL, ServiceError } from '../../src/shared/api/index.ts';
import type { Cents, IsoInstant } from '../../src/shared/domain/index.ts';
import { isIsoDate } from '../../src/shared/periods/dates.ts';
import { chunksOf } from './body.ts';
import { readNotification } from './capture-notification.ts';

/** Room for the longest valid body with every character escaped. */
const MAX_BODY_BYTES = 8 * 1024;
/** As in the ledger and the wallet, so that whatever waits in the inbox can be logged. */
const MAX_NAME = 200;
const MAX_AMOUNT: Cents = 1_000_000_000;
export { MAX_TOKEN_LABEL };

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** A phone without network may send late, but a date further back is a wrong clock. */
const MAX_AGE = 366 * DAY;

export interface NewCapture {
  merchant: string;
  amountCents: Cents;
  card: string | null;
  capturedAt: IsoInstant;
  /** The moment the phone gave, if exact to the second. The same one again is the same purchase sent again. */
  sentAt: IsoInstant | null;
}

const invalid = (message: string) => new ServiceError('invalid', message);

/** The body as text. It stops reading at the limit, whatever length the request claims to have. */
async function readBody(request: Request): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for await (const chunk of chunksOf(request.body)) {
    bytes += chunk.byteLength;
    if (bytes > MAX_BODY_BYTES) throw invalid('The request is too large.');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** The fields of a JSON body. */
function fieldsOf(text: string): Record<string, unknown> {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Without the cause: its message quotes the text.
    throw invalid('The body must be JSON.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw invalid('The body must be a JSON object.');
  return body as Record<string, unknown>;
}

export async function readCapture(request: Request, now: Date): Promise<NewCapture> {
  const text = await readBody(request);
  // JSON with fields always starts with a brace, and a notification never does. So one address takes both, whatever
  // content type the automation claims.
  const fields: { [K in keyof CaptureRequest]?: unknown } = text.trimStart().startsWith('{')
    ? fieldsOf(text)
    : notificationFields(text);
  const merchant = readText(fields.merchant, 'merchant', MAX_NAME);
  if (merchant === null) throw invalid('"merchant" is missing.');
  return {
    merchant,
    amountCents: readAmount(fields.amount),
    card: readText(fields.card, 'card', MAX_NAME),
    ...readMoment(fields.at, now),
  };
}

function notificationFields(text: string): CaptureRequest {
  const found = readNotification(text);
  if (!found) throw invalid('This is neither JSON nor a notification of a purchase in dollars.');
  const { merchant, amount, card } = found;
  // A bank's whole sentence can stand in for the shop's name, so it is cut instead of refused.
  return { merchant: cut(merchant), amount, ...(card !== null && { card }) };
}

/** To the longest name, never through the middle of a character. */
const cut = (name: string) => name.slice(0, MAX_NAME).replace(/[\ud800-\udbff]$/, '');

export async function readLabel(request: Request): Promise<string> {
  const { label } = fieldsOf(await readBody(request));
  const text = readText(label, 'label', MAX_TOKEN_LABEL);
  if (text === null) throw invalid('"label" is missing.');
  return text;
}

/** One line of text, or `null` when there is none: an automation sends an empty text for what it doesn't know. */
function readText(value: unknown, name: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid(`"${name}" must be text.`);
  const text = value.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (text.length > max) throw invalid(`"${name}" is longer than ${max} characters.`);
  return text || null;
}

/** An amount in dollars, as phones write it: digits, with the currency before or after them. */
const DOLLARS = /^(?:USD|(?:US)?\$)?\s*([\d.,\s]+?)\s*(?:USD|(?:US)?\$)?$/i;

/** Only forms with one possible reading. `12.345` isn't among them: cents are never three digits. */
const AMOUNT_FORMS = [
  /^(\d*)(?:\.(\d{1,2}))?$/, // 1234.56 and .50
  /^([1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?$/, // 1,234.56
  /^([1-9]\d{0,2}(?:\s\d{3})+)(?:[.,](\d{1,2}))?$/, // 1 234,56
  /^([1-9]\d{0,2}(?:\.\d{3})+),(\d{1,2})$/, // 1.234,56
  /^(\d+),(\d{1,2})$/, // 12,50
];

/** Whole cents, or `null` when it can't be read as one amount in dollars. */
function parseAmount(value: unknown): Cents | null {
  if (typeof value === 'number') {
    // The nearest cent, unless the number isn't one in cents. A phone's own rounding error is far smaller.
    const cents = Math.round(value * 100);
    return Math.abs(value * 100 - cents) < 0.01 ? cents : null;
  }
  // The limit on the length also keeps the patterns fast.
  if (typeof value !== 'string' || value.length > 40) return null;
  const digits = DOLLARS.exec(value.trim())?.[1];
  if (digits === undefined) return null;
  for (const form of AMOUNT_FORMS) {
    const parts = form.exec(digits);
    if (!parts) continue;
    const [, whole = '', cents = ''] = parts;
    // Both are whole numbers, so nothing is rounded.
    return Number(whole.replace(/\D/g, '')) * 100 + Number(cents.padEnd(2, '0'));
  }
  return null;
}

function readAmount(value: unknown): Cents {
  const cents = parseAmount(value);
  if (cents === null) throw invalid('"amount" must be an amount in dollars, such as 12.50.');
  // A refund or a card check is not a purchase.
  if (cents <= 0) throw invalid('"amount" must be more than zero.');
  if (cents > MAX_AMOUNT) throw invalid('"amount" is too large.');
  return cents;
}

const INSTANT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function readMoment(value: unknown, now: Date): Pick<NewCapture, 'capturedAt' | 'sentAt'> {
  if (value === undefined || value === null || value === '')
    return { capturedAt: now.toISOString(), sentAt: null };
  const [, day = ''] = (typeof value === 'string' && INSTANT.exec(value)) || [];
  const moment = isIsoDate(day) ? Date.parse(value as string) : NaN;
  if (Number.isNaN(moment))
    throw invalid('"at" must be a date and time with its offset, such as 2030-01-31T18:30:00Z.');
  const age = now.getTime() - moment;
  if (age > MAX_AGE || age < -DAY) throw invalid('"at" is too far from today.');
  return {
    // Nothing is bought after it was sent: then the phone's clock is ahead.
    capturedAt: new Date(Math.min(moment, now.getTime())).toISOString(),
    // A whole minute may be a time without its seconds, which two purchases can share.
    sentAt: moment % MINUTE === 0 ? null : new Date(moment).toISOString(),
  };
}
