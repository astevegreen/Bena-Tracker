// What a `/quick-log#merchant=…&amount=…&card=…` link brings. Only the fragment is read: a browser never sends it
// to a server. It comes off the address as soon as the app loads, before a sign-in can put the address in a request,
// and waits in this tab until the screen takes it.
import type { Cents } from '../../shared/domain/index.ts';
import { parseMoney } from '../../ui/money-format.ts';

export interface Handoff {
  merchant: string;
  amountCents?: Cents;
  card?: string;
}

export const PATH = '/quick-log';
const KEY = 'bena:quick-log';
/** As long as a captured name may be. */
const MAX_NAME = 200;
const MAX_AMOUNT: Cents = 1_000_000_000;

/** One line of plain text. Anything can be in a link: control and direction marks go. */
function text(value: string | null): string {
  return (value ?? '')
    .slice(0, 2_000)
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .trim();
}

function amount(value: string | null): Cents | undefined {
  const cents = parseMoney(text(value).replace(/^(?:USD|US\$)\s*|\s*USD$/gi, ''));
  return cents !== null && cents > 0 && cents <= MAX_AMOUNT ? cents : undefined;
}

/** `null` when the fragment brings nothing. */
export function parseFragment(hash: string): Handoff | null {
  const fields = new URLSearchParams(hash.replace(/^#/, ''));
  const merchant = text(fields.get('merchant'));
  const amountCents = amount(fields.get('amount'));
  const card = text(fields.get('card'));
  if (!merchant && amountCents === undefined && !card) return null;
  return { merchant, ...(amountCents !== undefined && { amountCents }), ...(card && { card }) };
}

let pending: Handoff | null = null;
const listeners = new Set<() => void>();

const inTab = <T>(access: (storage: Storage) => T): T | null => {
  try {
    return access(sessionStorage);
  } catch {
    return null;
  }
};

const set = (next: Handoff | null) => {
  pending = next;
  for (const listener of [...listeners]) listener();
};

/** Reads the fragment of a quick-log address and clears it from the address. */
export function takeFromAddress(): void {
  const { pathname, search, hash } = location;
  if (pathname !== PATH && pathname !== `${PATH}/`) return;
  if (hash === '') return;
  history.replaceState(history.state, '', `${pathname}${search}`);
  const found = parseFragment(hash);
  if (!found) return;
  inTab((storage) => storage.setItem(KEY, JSON.stringify(found)));
  set(found);
}

/** What a sign-in that loaded the page again left behind. It is removed from the tab's storage as it is read. */
function kept(): Handoff | null {
  const stored = inTab((storage) => {
    const value = storage.getItem(KEY);
    storage.removeItem(KEY);
    return value;
  });
  if (!stored) return null;
  try {
    const { merchant, amountCents, card } = JSON.parse(stored) as Handoff;
    return {
      merchant: String(merchant),
      ...(amountCents && { amountCents }),
      ...(card && { card }),
    };
  } catch {
    return null;
  }
}

export const handoff = {
  get: (): Handoff | null => {
    if (pending) inTab((storage) => storage.removeItem(KEY));
    else pending = kept();
    return pending;
  },
  clear: (): void => {
    inTab((storage) => storage.removeItem(KEY));
    set(null);
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** Once, as the app loads, and again when the open app gets another link. */
export function watchAddress(): void {
  // The registry of routes is also read where there is no page, as by tests in Node.
  if (typeof window === 'undefined') return;
  takeFromAddress();
  window.addEventListener('hashchange', takeFromAddress);
  window.addEventListener('popstate', takeFromAddress);
}
