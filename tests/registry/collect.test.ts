import { expect, test } from 'vitest';
import { collect, idFromPath } from '../../src/registry/collect.ts';

test('a module is named after its folder, or after its file when it is one file', () => {
  expect(idFromPath('./my_widget/index.tsx')).toBe('my_widget');
  expect(idFromPath('../themes/ledger-light.ts')).toBe('ledger-light');
});

test('modules come in the order they ask for, and ties go by id', () => {
  const found = collect('thing', {
    './c/index.ts': { id: 'c', order: 10 },
    './b/index.ts': { id: 'b', order: 20 },
    './a/index.ts': { id: 'a', order: 20 },
  });
  expect(found.map((item) => item.id)).toEqual(['c', 'a', 'b']);
});

test('a module without a default export, or with another id than its folder, is an error that names it', () => {
  expect(() => collect('thing', { './a/index.ts': undefined })).toThrow(
    'thing ./a/index.ts has no default export',
  );
  expect(() => collect('thing', { './a/index.ts': { id: 'b', order: 1 } })).toThrow(
    'thing ./a/index.ts has the id "b", not "a"',
  );
});
