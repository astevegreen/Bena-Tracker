// One spelling for what a member types and for what the catalog and offers call things, so the two compare.
import { normalizePhrase } from '../shared/domain/index.ts';

/** `movies` and `movie`, `groceries` and `grocery` end up the same, as long as both sides come through here. */
function stem(word: string): string {
  if (word.length <= 3) return word;
  let stemmed = word;
  if (/(?:ch|sh|x)es$/.test(word)) stemmed = word.slice(0, -2);
  else if (/[^su]s$/.test(word)) stemmed = word.slice(0, -1);
  return stemmed.endsWith('ie') && stemmed.length > 3 ? `${stemmed.slice(0, -2)}y` : stemmed;
}

/**
 * The words of a name or a phrase. A `+` that is part of a name is read as `plus`, which is how it is typed, and
 * apostrophes join rather than split (`Joe's`).
 */
export function words(text: string): string[] {
  const joined = text
    .replace(/['’]/g, '')
    .replace(/\+/g, (_, at: number, all: string) =>
      at > 0 && all[at - 1] !== ' ' ? ' plus' : ' ',
    );
  const normalized = normalizePhrase(joined);
  const found = normalized === '' ? [] : normalized.split(' ').map(stem);
  // `The New York Times` is looked for without its article.
  return found[0] === 'the' ? found.slice(1) : found;
}

/** Where `term` appears in `phrase`, as `[first, end)` word positions. */
export interface Span {
  first: number;
  end: number;
  /** The last word is still being typed: it only starts the term's word. */
  partial: boolean;
}

/** A half-typed word counts from this length. */
const PARTIAL_FROM = 3;

/**
 * Every place where `term` is in `phrase`. With `typing`, the phrase's last word may be the beginning of a word of
 * the term.
 */
export function spansOf(
  phrase: readonly string[],
  term: readonly string[],
  typing: boolean,
): Span[] {
  const spans: Span[] = [];
  if (term.length === 0) return spans;
  const last = phrase.length - 1;
  for (let first = 0; first <= last; first += 1) {
    let partial = false;
    let matched = 0;
    while (matched < term.length) {
      const at = first + matched;
      const word = phrase[at];
      const wanted = term[matched] as string;
      if (word === wanted) matched += 1;
      else if (typing && at === last && word !== undefined && word.length >= PARTIAL_FROM) {
        if (!wanted.startsWith(word)) break;
        partial = true;
        matched += 1;
        break;
      } else break;
    }
    // A half-typed last word can end the phrase inside a longer term.
    if (matched === term.length || partial) {
      spans.push({ first, end: first + matched, partial });
    }
  }
  return spans;
}

/** Whether `phrase` is the first whole words of the longer name `term`, as `united` is of `United Airlines`. */
export function startsName(phrase: readonly string[], term: readonly string[]): boolean {
  return (
    phrase.length < term.length &&
    phrase.join('').length >= PARTIAL_FROM &&
    phrase.every((word, at) => word === term[at])
  );
}
