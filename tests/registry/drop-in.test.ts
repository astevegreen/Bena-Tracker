// The promise that later work rests on: a new folder is a new feature, and no other file changes. The app is copied
// to a temp folder, one module of each kind is added there as new files, and the copy is loaded and built.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, createServer, type InlineConfig, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';

const ROOT = path.join(import.meta.dirname, '../..');
const COPIED = ['src', 'catalog', 'public', 'tools/catalog', 'index.html', 'package.json'];
const CONFIGS = ['vite.config.ts', 'tsconfig.json', 'tsconfig.base.json'];

const component = '() => null';
/** One new file per kind of module, with nothing but a default export. */
const ADDED: Record<string, string> = {
  'src/widgets/probe/index.tsx': `export default { id: 'probe', order: 5, title: 'Probe', defaultTab: 'today', Component: ${component} };`,
  'src/routes/probe/index.tsx': `export default { id: 'probe', order: 5, path: '/probe', title: 'Probe', Component: ${component} };`,
  'src/settings/sections/probe/index.tsx': `export default { id: 'probe', order: 5, page: 'data', title: 'Probe', Component: ${component} };`,
  'src/mounts/probe/index.tsx': `export default { id: 'probe', order: 5, slot: 'overlay', scope: 'always', Component: ${component} };`,
  'src/themes/probe.ts': `export default { id: 'probe', name: 'Probe', order: 5, colorScheme: 'dark', tokens: {} };`,
  'src/which-card/sources/probe.ts': `export default { id: 'probe', order: 5, suggest: () => [] };`,
  'src/auth/methods/probe/index.ts': `export default { id: 'probe', order: 5, label: 'Probe', emphasis: 'secondary', resumeOrder: 5, resume: async () => null, signIn: async () => null };`,
  'src/pwa/sw/handlers/probe.ts': `export default { id: 'probe', order: 5, install: (worker) => { worker.addEventListener('probe-event', () => undefined); } };`,
};
const CARD = 'catalog/cards/probe/card.json';
const REGISTRIES = [
  ['src/widgets/registry.ts', 'widgets'],
  ['src/routes/registry.ts', 'routes'],
  ['src/settings/registry.ts', 'settingsSections'],
  ['src/mounts/registry.ts', 'mounts'],
  ['src/theming/registry.ts', 'themes'],
  ['src/which-card/registry.ts', 'whichCardSources'],
  ['src/auth/registry.ts', 'signInMethods'],
] as const;

let dir: string;
let config: InlineConfig;
let server: ViteDevServer;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'bena-drop-in-'));
  for (const entry of [...COPIED, ...CONFIGS])
    cpSync(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'junction');

  const card = JSON.parse(
    readFileSync(path.join(dir, 'catalog/cards/chase/freedom-flex.json'), 'utf8'),
  ) as object;
  for (const [file, text] of Object.entries({
    ...ADDED,
    [CARD]: JSON.stringify({ ...card, id: 'probe/card', name: 'Probe card' }),
  })) {
    const target = path.join(dir, file);
    if (existsSync(target)) throw new Error(`${file} is not a new file`);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }

  config = {
    root: dir,
    configFile: path.join(dir, 'vite.config.ts'),
    configLoader: 'runner',
    cacheDir: path.join(dir, '.vite'),
    logLevel: 'error',
  };
  server = await createServer({
    ...config,
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  // The first load compiles all of the app, which takes seconds on a busy computer: setup, not what a test times.
  for (const [file] of REGISTRIES) await server.ssrLoadModule(`/${file}`);
}, 60_000);

afterAll(async () => {
  await server.close();
  // The link first: deleting the copy must never reach into the real node_modules.
  rmSync(path.join(dir, 'node_modules'));
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

test.each(REGISTRIES)('a new module in its folder is in %s', async (file, list) => {
  const registry = await server.ssrLoadModule(`/${file}`);
  const ids = (registry[list] as { id: string }[]).map((item) => item.id);
  expect(ids).toContain('probe');
  // Its `order` is the lowest, so it comes first.
  expect(ids[0]).toBe('probe');
});

test('a new widget joins the tab it names', async () => {
  const { widgetsOnTab } = await server.ssrLoadModule('/src/widgets/registry.ts');
  const { DEFAULT_LAYOUT } = await server.ssrLoadModule('/src/shared/domain/index.ts');
  const shown = (widgetsOnTab as (layout: unknown, tab: string) => { id: string }[])(
    DEFAULT_LAYOUT,
    'today',
  );
  expect(shown.map((widget) => widget.id)).toContain('probe');
});

test('a new card file is in the catalog the app loads', async () => {
  const { loadCatalog } = await server.ssrLoadModule('/src/catalog/index.ts');
  const catalog = await (loadCatalog as () => Promise<{ cards: Record<string, unknown> }>)();
  expect(catalog.cards['probe/card']).toMatchObject({ name: 'Probe card' });
});

test('the build holds the service worker with its new handler, the app to keep, and the catalog file', async () => {
  await build(config);
  const read = (file: string) => readFileSync(path.join(dir, 'dist', file), 'utf8');
  const worker = read('sw.js');
  expect(worker).toContain('probe-event');
  expect(worker).toContain('SKIP_WAITING');
  expect(worker).not.toContain('__WB_MANIFEST');
  expect(worker).toMatch(/url:\s*["']index\.html["']|["']url["']:\s*["']index\.html["']/);
  expect(worker).toMatch(/assets\/index-[\w-]+\.js/);
  expect(read('index.html')).toContain('manifest.webmanifest');
  const catalog = JSON.parse(read('catalog.json')) as { cards: Record<string, unknown> };
  expect(Object.keys(catalog.cards)).toContain('probe/card');
}, 60_000);
