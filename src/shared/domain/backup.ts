// The one file format for an export, a restore and the Worker's snapshots.
import type { CardInstance, HouseholdSettings, Member, MemberPreferences } from './household.ts';
import type { LedgerEvent } from './ledger.ts';
import type { IsoInstant } from './primitives.ts';
import type { DiningSpot, Enrollment, LearnedAlias, TargetedOffer, Voucher } from './wallet.ts';

/** Raise it when a stored shape changes, and teach restore to read the older one. */
export const SCHEMA_VERSION = 1;

/** Everything the household shares. One person's private searches are left out on purpose. */
export interface HouseholdData {
  settings: HouseholdSettings;
  members: Member[];
  cards: CardInstance[];
  ledger: LedgerEvent[];
  vouchers: Voucher[];
  offers: TargetedOffer[];
  diningSpots: DiningSpot[];
  enrollments: Enrollment[];
  aliases: LearnedAlias[];
  preferences: MemberPreferences[];
}

export interface HouseholdBackup {
  schemaVersion: number;
  exportedAt: IsoInstant;
  data: HouseholdData;
}
