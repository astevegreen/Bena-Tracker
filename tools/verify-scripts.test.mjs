// What `pnpm gate` and `pnpm verify` run. They name scripts in a pattern, and pnpm skips a name that matches no script
// without a word, so these tests keep the names and the scripts together.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ESLint } from 'eslint';
import { cleanEnv, tempDir, writeFiles } from './test-helpers.mjs';

const ROOT = path.join(import.meta.dirname, '..');
const { scripts } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

const GATE = [
  'format:check',
  'lint',
  'test',
  'test:catalog',
  'test:tools',
  'test:worker',
  'typecheck',
];
const PARALLEL = /pnpm run --no-bail "\/\^\((?<names>[a-z:|]+)\)\$\/"$/;

const named = (script) => PARALLEL.exec(scripts[script])?.groups.names.split('|').sort();

test('gate and verify name exactly the checks they must run, and each is a script', () => {
  assert.deepEqual(named('gate'), GATE);
  assert.deepEqual(named('verify'), [...GATE, 'build', 'test:rules'].sort());
  for (const name of named('verify')) assert.ok(scripts[name], name);
});

test('every test and typecheck script is part of verify', () => {
  const tests = Object.keys(scripts).filter((name) => /^test(:|$)/.test(name));
  for (const name of tests) assert.ok(named('verify').includes(name), name);
  const typechecks = Object.keys(scripts).filter((name) => name.startsWith('typecheck:'));
  assert.equal(scripts.typecheck, 'pnpm run "/^typecheck:/"');
  assert.ok(typechecks.length >= 5, typechecks.join());
});

test('every Vitest project has a script that runs it', () => {
  const config = readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  const projects = [...config.matchAll(/^ +name: '([a-z]+)'/gm)].map((m) => m[1]);
  assert.ok(projects.length >= 4, projects.join());
  const run = Object.entries(scripts)
    .filter(([name]) => name.startsWith('test'))
    .map(([, script]) => script)
    .join(' ');
  for (const project of projects) assert.match(run, new RegExp(`--project ${project}\\b`));
});

test('one failing check fails the whole run, and the others still report', () => {
  const dir = tempDir('bena-parallel-');
  const say = (word, code) => `node -e "console.log('${word}');process.exitCode=${code}"`;
  const run = 'pnpm run --no-bail "/^(one|two)$/"';
  const pkg = { private: true, scripts: { one: say('first', 1), two: say('second', 0), run } };
  writeFiles(dir, { 'package.json': JSON.stringify(pkg) });
  const r = spawnSync('pnpm run run', { cwd: dir, encoding: 'utf8', shell: true, env: cleanEnv() });
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /first/);
  assert.match(r.stdout, /second/);
});

test('lint keeps each part of the code to the imports that exist where it runs', async () => {
  const rule = async (file) => {
    const config = await new ESLint({ cwd: ROOT }).calculateConfigForFile(file);
    const [{ regex }] = config.rules['no-restricted-imports'][1].patterns;
    return new RegExp(regex, 'u');
  };
  const cases = {
    'src/widgets/a/index.tsx': {
      no: ['node:fs', '../../../worker/env.ts'],
      yes: ['react', '../../data/hooks.ts'],
    },
    'src/shared/periods/a.ts': {
      no: [
        'react',
        'node:fs',
        'zod',
        '@firebase/app',
        '../../ui/index.ts',
        '../../../worker/env.ts',
      ],
      yes: ['./dates.ts', '../domain/index.ts', '../catalog/files.ts'],
    },
    'worker/routes/a.ts': {
      no: ['node:fs', 'react', 'react-dom/server', '../../src/data/repository.ts'],
      yes: ['jose', '../lib/auth.ts', '../../src/shared/api/index.ts'],
    },
  };
  for (const [file, { no, yes }] of Object.entries(cases)) {
    const banned = await rule(file);
    for (const name of no) assert.match(name, banned, file);
    for (const name of yes) assert.doesNotMatch(name, banned, file);
  }
});
