// The words of a text of any length. `words` is made for a short phrase and stops after 120 characters, so it is
// given one word at a time.
import { words } from '../../which-card/terms.ts';

export const wordsOf = (text: string): string[] => text.split(/\s+/).flatMap((part) => words(part));

/** Whether every typed word begins a word of the text. */
export function startsEveryWord(typed: string, text: string): boolean {
  const found = wordsOf(text);
  return wordsOf(typed).every((word) => found.some((other) => other.startsWith(word)));
}
