import type { LearnedAlias } from './wallet.ts';

/** The alias cache holds at most this many phrases. */
export const MAX_ALIASES = 500;

/** One spelling per phrase: lower case, no accents or punctuation, single spaces. Safe as a document ID unless it is empty. */
export function normalizePhrase(phrase: string): string {
  return phrase
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 120)
    .trimEnd();
}

/** The phrases to delete so that `incoming` fits: the ones unused for longest, ties by id. */
export function aliasesToEvict(
  existing: readonly LearnedAlias[],
  incoming: LearnedAlias,
  max: number = MAX_ALIASES,
): string[] {
  const others = existing.filter((a) => a.id !== incoming.id);
  const excess = others.length + 1 - max;
  if (excess <= 0) return [];
  return others
    .toSorted((a, b) => compare(a.lastUsedOn, b.lastUsedOn) || compare(a.id, b.id))
    .slice(0, excess)
    .map((a) => a.id);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
