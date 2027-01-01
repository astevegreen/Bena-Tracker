// What agy may read here, and what of its answer may be posted. This repository is public and its household is
// private, and a checkout can hold private files that git ignores (seed data, keys, unpublished documents). Headless
// agy reads any file on the PC by default (1.5.14 and later), and can write too, so a prompt alone keeps nothing from
// it. Only this repository's copy of the audit has this file; tools/gemini-audit.mjs uses it in askGemini.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function git(root, args, env) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true, env });
  if (r.status !== 0)
    throw new Error(
      `git ${args[0]} failed: ${(r.stderr || r.error?.message || '').trim().split('\n')[0]}`,
    );
}

/**
 * Writes the files committed at HEAD to `dir`/repo and returns that folder: no ignored, untracked or uncommitted file
 * is in it. It goes through an index of its own, so the checkout's index is never touched.
 */
export function trackedCopy(root, dir) {
  const copy = path.join(dir, 'repo');
  mkdirSync(copy, { recursive: true });
  const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'repo.index') };
  git(root, ['read-tree', 'HEAD'], env);
  git(root, ['checkout-index', '--all', `--prefix=${copy.replaceAll('\\', '/')}/`], env);
  return copy;
}

/**
 * agy's settings for one run (`--settings`, never saved). Default mode with outside access off refuses a read outside
 * the copy and the material's folder; Auto mode, its default, would allow it. The deny rules also refuse the checkout
 * by name, and everything but reading. agy always allows the system temp folder, and no setting turns that off.
 */
export const agySettings = (root) =>
  JSON.stringify({
    agentMode: '',
    allowNonWorkspaceAccess: false,
    permissions: {
      deny: [
        `read_file(${root.replaceAll('\\', '/')})`,
        'write_file(*)',
        'command(*)',
        'mcp(*)',
        'read_url(*)',
        'execute_url(*)',
      ],
    },
  });

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
// A folder's path as a model may write it: either slash, any letter case, with or without file:///.
const folder = (dir) =>
  String.raw`(?:file:\/{2,3})?${dir
    .split(/[\\/]/)
    .filter(Boolean)
    .map(escaped)
    .join(String.raw`[\\/]+`)}`;

/**
 * agy's words made fit for a public comment: a link to a file on this PC becomes its label, a path in the copy becomes
 * a repository path, and the home folder becomes ~.
 */
export function publicText(text, copy, home = os.homedir()) {
  return String(text)
    .replace(/\[([^\]\n]*)\]\(file:[^)\n]*\)/gi, '$1')
    .replace(new RegExp(String.raw`\/?${folder(copy)}[\\/]*`, 'gi'), '')
    .replace(new RegExp(String.raw`\/?${folder(home)}`, 'gi'), '~');
}
