// What the Worker does for a signed-in member. Every call is a network request and can fail: a rejection is a
// `ServiceError`, and its code says what the app can do about it.
import type {
  AiStatus,
  CalendarSubscription,
  Capture,
  CaptureOutcome,
  CaptureToken,
  CoverageAnswer,
  CoverageQuestion,
  DiningAnswer,
  DiningQuestion,
  NewCalendarSubscription,
  NewCaptureToken,
  PurchaseAnswer,
  PurchaseQuestion,
  PushSubscriptionData,
  SnapshotInfo,
} from '../shared/api/index.ts';
import type { HouseholdBackup } from '../shared/domain/index.ts';

/** Purchases sent from the member's phone. To confirm one, log it first, with the capture's id as `eventId`. */
export interface CaptureService {
  /** Newest first. */
  list(): Promise<Capture[]>;
  resolve(id: string, outcome: CaptureOutcome): Promise<void>;
}

export interface CaptureTokenService {
  list(): Promise<CaptureToken[]>;
  create(label: string): Promise<NewCaptureToken>;
  revoke(id: string): Promise<void>;
}

export interface CalendarService {
  status(): Promise<CalendarSubscription>;
  /** Also replaces the address: the old one stops working. */
  create(): Promise<NewCalendarSubscription>;
  revoke(): Promise<void>;
}

export interface PushService {
  /** The application server key to subscribe with, base64url. */
  publicKey(): Promise<string>;
  /** Registering the same device again is fine. */
  register(subscription: PushSubscriptionData): Promise<void>;
  unregister(endpoint: string): Promise<void>;
}

export interface SnapshotService {
  /** Newest first. */
  list(): Promise<SnapshotInfo[]>;
  download(id: string): Promise<HouseholdBackup>;
}

export interface AiService {
  /** Ask first: without a key the other calls reject with `not_configured`. */
  status(): Promise<AiStatus>;
  interpretPurchase(question: PurchaseQuestion): Promise<PurchaseAnswer>;
  matchCoverage(question: CoverageQuestion): Promise<CoverageAnswer>;
  discoverDining(question: DiningQuestion): Promise<DiningAnswer>;
}

export interface HouseholdService {
  readonly captures: CaptureService;
  readonly captureTokens: CaptureTokenService;
  readonly calendar: CalendarService;
  readonly push: PushService;
  readonly snapshots: SnapshotService;
  readonly ai: AiService;
}
