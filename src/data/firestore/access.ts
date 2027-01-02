// Whether an address may use a household, and as whom. The rules decide; this finds out what they will say.
import {
  getDocFromCache,
  getDocFromServer,
  onSnapshot,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import type { HouseholdId, MemberId } from '../../shared/domain/index.ts';
import { isDenied } from './errors.ts';
import { allowlistEntry } from './refs.ts';

export interface Access {
  householdId: HouseholdId;
  memberId: MemberId;
}

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);

/** An entry that was typed wrong opens nothing, here as in the rules. */
function accessIn(data: DocumentData | undefined): Access | null {
  const { householdId, memberId } = data ?? {};
  return isId(householdId) && isId(memberId) ? { householdId, memberId } : null;
}

const same = (a: Access, b: Access | null) =>
  a.householdId === b?.householdId && a.memberId === b.memberId;

/** `null`: the address isn't invited. Rejects when the server can't be reached, or the cache doesn't know. */
export async function readAccess(
  db: Firestore,
  address: string,
  from: 'server' | 'cache',
): Promise<Access | null> {
  const entry = allowlistEntry(db, address);
  try {
    const snapshot = await (from === 'cache' ? getDocFromCache(entry) : getDocFromServer(entry));
    return accessIn(snapshot.data());
  } catch (error) {
    // Only an unverified address is refused its own entry.
    if (isDenied(error)) return null;
    throw error;
  }
}

export interface AccessWatch {
  /** Something was refused: find out whether that is because access is gone. */
  check(): void;
  stop(): void;
}

/**
 * Calls `onWithdrawn` once, when the server says that the entry is gone or names someone else. Only the server's word
 * counts: without a connection there is none, and a single refused write or listener can have another reason.
 */
export function watchAccess(
  db: Firestore,
  address: string,
  access: Access,
  onWithdrawn: () => void,
): AccessWatch {
  let active = true;
  let checking = false;
  const withdrawn = () => {
    if (!active) return;
    stop();
    onWithdrawn();
  };
  const check = () => {
    if (!active || checking) return;
    checking = true;
    readAccess(db, address, 'server')
      .then(
        (now) => {
          if (!same(access, now)) withdrawn();
        },
        // Not reached. The next refusal asks again.
        () => undefined,
      )
      .finally(() => {
        checking = false;
      });
  };
  const unsubscribe = onSnapshot(
    allowlistEntry(db, address),
    (snapshot) => {
      if (!snapshot.metadata.fromCache && !same(access, accessIn(snapshot.data()))) withdrawn();
    },
    check,
  );
  function stop() {
    active = false;
    unsubscribe();
  }
  return { check, stop };
}
