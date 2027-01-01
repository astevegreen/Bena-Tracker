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
  return r.stdout.trim();
}

/** The checkout at `root`, and the main one when `root` is a worktree of it: both can hold private files. */
export function checkouts(root) {
  const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return [...new Set([root, path.dirname(common)].map((dir) => path.resolve(dir)))];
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
 * the copy and the material's folder; Auto mode, its default, would allow it. The deny rules also refuse the checkouts
 * by name, and everything but reading. agy always allows the system temp folder, and no setting turns that off.
 */
export const agySettings = (roots) =>
  JSON.stringify({
    agentMode: '',
    allowNonWorkspaceAccess: false,
    permissions: {
      deny: [
        ...roots.map((root) => `read_file(${root.replaceAll('\\', '/')})`),
        'write_file(*)',
        'command(*)',
        'mcp(*)',
        'read_url(*)',
        'execute_url(*)',
      ],
    },
  });

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
// One part of a path, plain or URL-encoded. A drive is C:, c%3A in a URL, or /c in Git Bash.
const part = (name) => {
  const drive = /^([a-z]):$/i.exec(name)?.[1];
  if (drive) return `(?:${drive}(?::|%3A)|(?<![\\w.])/${drive}(?=/))`;
  return `(?:${escaped(name)}|${escaped(encodeURIComponent(name))})`;
};
// A folder as a model or git may write it: either slash, any letter case, with or without file:///.
const folder = (dir) => {
  const names = dir.split(/[\\/]/).filter(Boolean);
  // A path without a drive keeps its leading slash, so a home of /root never matches the plain word "root".
  const start = /^[a-z]:$/i.test(names[0]) ? String.raw`\/?` : String.raw`(?<![\w.])\/`;
  return String.raw`(?:file:\/{2})?${start}${names.map(part).join(String.raw`[\\/]+`)}(?![\w-])`;
};

// A link to a file: its label, then its target, on one line. A target ends at its first ")". It runs on only when it still
// reads as the path: in angle brackets, or after paired brackets in a name, as in "a(1).ts", with no space after them.
// Running on any sooner could take a finding's text with it, and change the verdict.
const fileTarget = [
  String.raw`<[ \t]*file:[^<>\n]*>(?:[ \t]+"[^"\n]*")?[ \t]*\)`, // <path>, perhaps with a title
  String.raw`<[ \t]*file:[^<>)\n]*>`, // <path> with the link's ")" missing
  String.raw`file:[^()\n]*(?:\([^()\\/\n]*\)[^()\s]*)+[ \t]*\)`, // paired brackets in the path
  String.raw`(?:<[ \t]*)?file:[^)\n]*\)?`, // the rest: up to the first ")", or the line's end
].join('|');
const fileLink = new RegExp(String.raw`(?:\[([^[\]\n]*))?\]\([ \t]*(?:${fileTarget})`, 'gi');

/**
 * Text made fit for a public comment: a link to a file on this PC becomes its label, a path in the copy or a checkout
 * (`dirs`) becomes a repository path, and the home folder becomes ~.
 */
export function publicText(text, dirs, home = os.homedir()) {
  // A finding's tag keeps its brackets even as a link's label: the verdict counts "[blocker]".
  let out = String(text).replace(fileLink, (_, label = '') =>
    /^(?:blocker|note)$/i.test(label) ? `[${label}]` : label,
  );
  // The longest first, so a worktree inside the main checkout is taken out whole.
  for (const dir of [...dirs].sort((a, b) => b.length - a.length))
    out = out.replace(new RegExp(String.raw`${folder(dir)}[\\/]*`, 'gi'), '');
  return out.replace(new RegExp(folder(home), 'gi'), '~');
}
