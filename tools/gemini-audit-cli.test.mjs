// The audit script's command line: these runs stop before any gh or agy call. Split from gemini-audit.test.mjs, which
// is one file in flashcards, to keep both under this repository's 600 lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const SCRIPT = path.join(import.meta.dirname, 'gemini-audit.mjs');
const run = (...args) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', windowsHide: true });

test('the usage names the pr <n> merge gate, and every other mode is refused, the old batch included', () => {
  for (const args of [
    [],
    ['weekly'],
    ['specs', '3'],
    ['prs'],
    ['batch'],
    ['batch', '--if-due'],
    ['batch', '--owed', '3'],
    ['pr', '3', '--owed', '4'],
  ]) {
    const r = run(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /^usage: node tools\/gemini-audit\.mjs pr <n>/, args.join(' '));
  }
});

test('pr needs one pull request number', () => {
  for (const args of [['pr'], ['pr', 'abc'], ['pr', '1', '2'], ['pr', '1', '--asked']]) {
    const r = run(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /usage:/);
  }
});
