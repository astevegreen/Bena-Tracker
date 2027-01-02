// Purchases sent from a phone's own automation. They wait in the Worker's inbox until a member confirms them.
import type { Cents, IsoDate, IsoInstant } from '../domain/index.ts';

export const CAPTURE_PATHS = {
  /** POST, with a capture token as the bearer token. Can only add to that member's inbox. */
  post: '/api/capture',
  /** GET lists the signed-in member's captures; DELETE `/api/captures/<id>?outcome=confirmed|dismissed`. */
  inbox: '/api/captures',
  /** GET lists, POST creates, DELETE `/api/capture-tokens/<id>` revokes. */
  tokens: '/api/capture-tokens',
} as const;

/** Further posts are refused until some are confirmed or dismissed. */
export const MAX_PENDING_CAPTURES = 200;
/** In characters, once spaces are collapsed and trimmed. */
export const MAX_TOKEN_LABEL = 60;
/** Per member: one for each phone and a few to spare. */
export const MAX_CAPTURE_TOKENS = 10;
/** A handled capture is deleted after this long. */
export const CAPTURE_RETENTION_DAYS = 30;

/** The body a phone posts, as JSON. It can also post a notification as plain text: the title, then the text below. */
export interface CaptureRequest {
  merchant: string;
  /** In dollars, as phones send it: `12.5`, or text such as `$12.50`. */
  amount: number | string;
  /** The card's name on the phone. */
  card?: string;
  /** When it happened. Absent: now. */
  at?: IsoInstant;
}

export interface Capture {
  id: string;
  merchant: string;
  amountCents: Cents;
  card?: string;
  capturedAt: IsoInstant;
}

export type CaptureOutcome = 'confirmed' | 'dismissed';

export interface CaptureToken {
  id: string;
  label: string;
  createdOn: IsoDate;
  lastUsedOn?: IsoDate;
}

/** The only time the token itself is shown: the Worker keeps a hash. */
export interface NewCaptureToken {
  info: CaptureToken;
  token: string;
}
