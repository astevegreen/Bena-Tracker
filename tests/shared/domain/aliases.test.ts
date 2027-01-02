import { expect, test } from 'vitest';
import { aliasesToEvict, normalizePhrase } from '../../../src/shared/domain/aliases.ts';
import type { LearnedAlias } from '../../../src/shared/domain/index.ts';

const alias = (id: string, lastUsedOn: string): LearnedAlias =>
  ({ id, lastUsedOn }) as LearnedAlias;

test('the same words in another spelling are the same phrase', () => {
  expect(normalizePhrase('  Café   Zoë’s — Diner! ')).toBe('cafe zoe s diner');
  expect(normalizePhrase('7/11')).toBe('7 11');
  expect(normalizePhrase('a'.repeat(300))).toHaveLength(120);
  // An id may not hold a slash or be a dot.
  expect(normalizePhrase('../.')).toBe('');
});

test('the phrases unused for longest make room, never the new one', () => {
  const existing = [
    alias('b', '2030-01-01'),
    alias('a', '2030-01-01'),
    alias('c', '2029-12-31'),
    alias('d', '2030-02-01'),
  ];
  expect(aliasesToEvict(existing, alias('new', '2020-01-01'), 5)).toEqual([]);
  expect(aliasesToEvict(existing, alias('new', '2020-01-01'), 3)).toEqual(['c', 'a']);
  // One that is used again takes no more room.
  expect(aliasesToEvict(existing, alias('c', '2030-03-01'), 4)).toEqual([]);
});
