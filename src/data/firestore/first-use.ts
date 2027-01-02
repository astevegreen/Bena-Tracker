// What a household needs before the app can show it, made by the first device that signs in.
import { doc, getDocsFromServer, runTransaction, type Firestore } from 'firebase/firestore';
import type { HouseholdSettings, Member } from '../../shared/domain/index.ts';
import type { Access } from './access.ts';
import { toStored } from './documents.ts';
import { householdRefs } from './refs.ts';

export interface Newcomer {
  /** As the account has it; only the first word is used. */
  displayName?: string | null;
  timeZone?: string | undefined;
}

/** Neutral, and the settings can change all of it. */
const FIRST_SETTINGS = { name: 'Our household', feeWaived: false };

const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/**
 * Creates the settings and this person's own member document, each only when it is missing. A transaction, so that two
 * first devices don't overwrite each other: the second one starts again and finds what the first one wrote.
 */
export async function prepareHousehold(
  db: Firestore,
  { householdId, memberId }: Access,
  { displayName, timeZone = deviceTimeZone() }: Newcomer = {},
): Promise<void> {
  const refs = householdRefs(db, householdId);
  const me = doc(refs.list('members'), memberId);
  await runTransaction(db, async (transaction) => {
    const [settings, member] = await Promise.all([
      transaction.get(refs.settings),
      transaction.get(me),
    ]);
    if (!settings.exists()) {
      const first: HouseholdSettings = { id: householdId, ...FIRST_SETTINGS, timezone: timeZone };
      transaction.set(refs.settings, toStored(first));
    }
    if (!member.exists()) {
      const { docs } = await getDocsFromServer(refs.list('members'));
      const orders = docs.map((each) => Number(each.data().order) || 0);
      const added: Member = {
        id: memberId,
        name: firstName(displayName) ?? memberId,
        order: orders.length > 0 ? Math.max(...orders) + 1 : 0,
      };
      transaction.set(me, toStored(added));
    }
  });
}

const firstName = (name: string | null | undefined) =>
  name?.trim().split(/\s+/)[0]?.slice(0, 200) || undefined;
