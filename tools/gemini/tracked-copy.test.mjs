// What agy may read and what may be posted: the copy holds committed files only, the settings refuse the rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { sh, tempDir, tempRepo, writeFiles } from '../test-helpers.mjs';
import { agySettings, publicText, trackedCopy } from './tracked-copy.mjs';

test('the copy holds the committed files, and no ignored, untracked, staged or edited text', () => {
  const root = tempRepo({
    '.gitignore': '/private/\n.env\n',
    'src/a.ts': 'committed\n',
    'docs/b.md': 'b\n',
  });
  writeFiles(root, {
    'private/cards.json': 'secret',
    '.env': 'KEY=secret',
    'docs/SPEC.md': 'unpublished',
    'staged.md': 'staged',
    'src/a.ts': 'edited\n',
  });
  sh('git', ['add', 'staged.md'], root);
  const before = sh('git', ['status', '--porcelain'], root);
  const copy = trackedCopy(root, tempDir('bena-tracker-copy-'));
  assert.equal(readFileSync(path.join(copy, 'src/a.ts'), 'utf8').trim(), 'committed');
  assert.ok(existsSync(path.join(copy, 'docs/b.md')));
  for (const file of ['private', '.env', 'docs/SPEC.md', 'staged.md', '.git'])
    assert.equal(existsSync(path.join(copy, file)), false, file);
  assert.equal(sh('git', ['status', '--porcelain'], root), before, "the checkout's own index");
});

test('a folder that is no repository fails the audit instead of copying nothing', () => {
  assert.throws(() => trackedCopy(tempDir('no-repo-'), tempDir('copy-')), /git read-tree failed/);
});

test("agy's settings refuse the checkout, outside folders, writes, commands, tools and the web", () => {
  const s = JSON.parse(agySettings(String.raw`C:\work\Bena-Tracker`));
  assert.equal(s.agentMode, '', 'Auto mode reads anywhere');
  assert.equal(s.allowNonWorkspaceAccess, false);
  assert.deepEqual(s.permissions, {
    deny: [
      'read_file(C:/work/Bena-Tracker)',
      'write_file(*)',
      'command(*)',
      'mcp(*)',
      'read_url(*)',
      'execute_url(*)',
    ],
  });
});

test('the audit runs the models in the copy, under those settings, and posts only public text', () => {
  const script = readFileSync(path.join(import.meta.dirname, '../gemini-audit.mjs'), 'utf8');
  const ask = script.slice(script.indexOf('function askGemini('), script.indexOf('function post('));
  assert.match(ask, /const copy = trackedCopy\(ROOT, tmpDir\(\)\)/);
  assert.match(ask, /run\('agy', args, undefined, copy\)/);
  assert.match(ask, /'--settings', agySettings\(ROOT\)/);
  assert.match(ask, /response: publicText\(answer\.response, copy\)/);
  assert.match(ask, /err\.message = publicText\(err\.message, copy\)/);
  assert.doesNotMatch(ask, /run\('agy', args\)/);
});

test('paths on this PC never reach a comment', () => {
  const home = String.raw`C:\Users\sam`;
  const copy = String.raw`C:\Users\sam\AppData\Local\Temp\gemini-audit-x1\repo`;
  const clean = (text) => publicText(text, copy, home);
  const url = 'file:///C:/Users/sam/AppData/Local/Temp/gemini-audit-x1/repo/src/a.ts';
  assert.equal(clean(`[note] [a.ts:3](${url}#L3) is wrong`), '[note] a.ts:3 is wrong');
  assert.equal(clean(`[blocker] ${url}:3 wrong`), '[blocker] src/a.ts:3 wrong');
  assert.equal(clean(String.raw`[note] ${copy}\src\a.ts:3`), String.raw`[note] src\a.ts:3`);
  assert.equal(clean('see c:/users/SAM/notes.txt'), 'see ~/notes.txt');
  assert.equal(
    clean('/home/sam/x and [docs](https://example.com)'),
    '/home/sam/x and [docs](https://example.com)',
  );
  assert.equal(
    publicText('at /tmp/a/repo/src/a.ts:1', '/tmp/a/repo', '/home/sam'),
    'at src/a.ts:1',
  );
});
