// Runs the real Worker in Cloudflare's local runtime, from the real wrangler.jsonc, with an empty D1 of its own that
// has every migration applied, and a stand-in for the built app. Nothing leaves this machine: what the Worker fetches
// is answered by the test, or refused.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { unstable_startWorker } from 'wrangler';
import { copyMigrated } from './migrated.ts';
import { ROOT } from './root.ts';

export { ROOT };
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

interface WranglerConfig {
  main: string;
  assets: { directory: string; run_worker_first: string[] };
  d1_databases: { binding: string; database_name: string; migrations_dir: string }[];
  triggers: { crons: string[] };
  [key: string]: unknown;
}

export function readWranglerConfig(): WranglerConfig {
  const file = path.join(ROOT, 'wrangler.jsonc');
  const parsed = ts.parseConfigFileTextToJson(file, readFileSync(file, 'utf8'));
  if (parsed.error) throw new Error(`wrangler.jsonc: ${String(parsed.error.messageText)}`);
  return parsed.config as WranglerConfig;
}

export interface TestWorker {
  fetch(pathname: string, init?: RequestInit): Promise<Response>;
  /** Everything the Worker has logged so far. */
  logs(): string;
  /** Runs the daily cron. */
  scheduled(at: Date): Promise<void>;
  stop(): Promise<void>;
}

export interface TestWorkerOptions {
  /** Values for the optional names in `Env`. Made-up ones only. */
  vars?: Record<string, string>;
  /** Files of the built app, by path. `/index.html` and `/catalog.json` have a stand-in. */
  assets?: Record<string, string>;
  /** Answers what the Worker fetches, in place of the internet. Without it every fetch fails. */
  outbound?: (request: Request) => Response | Promise<Response>;
  /** Another entry than the Worker's own, from the repository's root: one that exposes `worker/lib/` to a test. */
  main?: string;
}

/** Starts one Worker. Takes seconds, so share it between the tests of a file (`beforeAll`). */
export async function startTestWorker(options: TestWorkerOptions = {}): Promise<TestWorker> {
  const logs: string[] = [];
  const dir = mkdtempSync(path.join(os.tmpdir(), 'bena-worker-'));
  const clean = () => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const assets = { '/index.html': 'the app', '/catalog.json': '{}', ...options.assets };
    for (const [name, text] of Object.entries(assets)) {
      const file = path.join(dir, 'assets', name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    const config = readWranglerConfig();
    const file = path.join(dir, 'wrangler.json');
    const persist = path.join(dir, 'state');
    const databases = config.d1_databases.map((d) => ({
      ...d,
      // A local database needs some id.
      database_id: d.database_name,
      migrations_dir: path.join(ROOT, d.migrations_dir),
    }));
    writeFileSync(
      file,
      JSON.stringify({
        ...config,
        $schema: undefined,
        main: path.join(ROOT, options.main ?? config.main),
        assets: { ...config.assets, directory: path.join(dir, 'assets') },
        d1_databases: databases,
        vars: options.vars ?? {},
      }),
    );
    copyMigrated(databases, persist, (into) => {
      for (const { database_name } of databases) migrate(file, into, database_name);
    });
    const worker = await unstable_startWorker({
      config: file,
      dev: {
        persist,
        server: { hostname: '127.0.0.1', port: 0 },
        inspector: false,
        watch: false,
        testScheduled: true,
        structuredLogsHandler: ({ message }) => logs.push(message),
        outboundService: async (request) => {
          if (!options.outbound) throw new Error('This test answers no outgoing request');
          return await options.outbound(request as unknown as Request);
        },
      },
    });
    await worker.ready;
    return {
      fetch: (pathname, init) =>
        worker.fetch(
          `http://app.example.com${pathname}`,
          init as Parameters<typeof worker.fetch>[1],
        ) as unknown as Promise<Response>,
      logs: () => logs.join('\n'),
      scheduled: async (at) => {
        const query = new URLSearchParams({
          format: 'json',
          cron: config.triggers.crons[0] ?? '',
          time: String(at.getTime()),
        });
        const response = await worker.fetch(`http://localhost/cdn-cgi/local/scheduled?${query}`);
        const text = await response.text();
        if (!text.includes('"outcome":"ok"')) throw new Error(`The cron ended with ${text}`);
      },
      stop: async () => {
        await worker.dispose();
        clean();
      },
    };
  } catch (error) {
    clean();
    throw error;
  }
}

function migrate(config: string, persist: string, database: string): void {
  const args = ['d1', 'migrations', 'apply', database, '--local', '--config', config];
  execFileSync(process.execPath, [WRANGLER, ...args, '--persist-to', persist], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  });
}
