// The paths of docs/firestore-layout.md.
import {
  collection,
  doc,
  type CollectionReference,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import type { HouseholdId, MemberId } from '../../shared/domain/index.ts';

export interface HouseholdRefs {
  settings: DocumentReference;
  list(
    name:
      | 'ledger'
      | 'members'
      | 'cards'
      | 'vouchers'
      | 'offers'
      | 'diningSpots'
      | 'enrollments'
      | 'preferences',
  ): CollectionReference;
  aliases: DocumentReference;
  preferences(memberId: MemberId): DocumentReference;
}

export function householdRefs(db: Firestore, householdId: HouseholdId): HouseholdRefs {
  const settings = doc(db, 'households', householdId);
  return {
    settings,
    list: (name) => collection(settings, name),
    aliases: doc(settings, 'aliases', 'all'),
    preferences: (memberId) => doc(settings, 'preferences', memberId),
  };
}

export const diningHistory = (db: Firestore, uid: string) =>
  collection(db, 'users', uid, 'diningHistory');

/** Entries are named by the address in lower case, whatever way the account spells it. */
export const allowlistEntry = (db: Firestore, address: string) =>
  doc(db, 'allowlist', address.toLowerCase());
