import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { AI_PATHS, CALENDAR_PATHS, CAPTURE_PATHS } from '../../src/shared/api/index.ts';
import { answer, JOBS, routeFor, ROUTES, runJobs } from '../../worker/index.ts';
import type { Env } from '../../worker/env.ts';
import type { StoredHousehold } from '../../worker/lib/household.ts';
import { notBuilt } from '../../worker/lib/respond.ts';
import type { WorkerJob } from '../../worker/types.ts';
import { readWranglerConfig, startTestWorker, type TestWorker } from './harness.ts';

let worker: TestWorker;

beforeAll(async () => {
  worker = await startTestWorker({ assets: { '/index.html': 'the app itself' } });
});

afterAll(async () => {
  await worker?.stop();
});

describe('in the local runtime', () => {
  test('answers the AI status: off', async () => {
    const response = await worker.fetch(AI_PATHS.status);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ enabled: false, dining: false });
  });

  test('an unknown API address is a JSON 404, not the app', async () => {
    const response = await worker.fetch('/api/nothing-here');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  test('any other address is the app', async () => {
    const response = await worker.fetch('/tab/credits', {
      headers: { 'sec-fetch-mode': 'navigate' },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('the app itself');
  });

  test('the daily cron runs', async () => {
    await worker.scheduled(new Date('2030-03-04T09:00:00Z'));
  });
});

/** The answer of a route that fails with `error`. */
const failingWith = (error: Error) => {
  const route = {
    id: 'example',
    paths: ['/api/example'],
    handle: () => Promise.reject(error),
  };
  const request = new Request('https://app.example.com/api/example');
  return answer(request, {} as Env, {} as ExecutionContext, [route]);
};

test('an unexpected error is a 503 that keeps its text to itself', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new Error('made-up private text');
  const response = await failingWith(error);
  expect(response.status).toBe(503);
  const body = await response.text();
  expect(body).not.toContain('private');
  expect(JSON.parse(body)).toMatchObject({ error: { code: 'unavailable' } });
  expect(log).toHaveBeenCalledWith(error);
  log.mockRestore();
});

test('no address is logged, since it can hold a token', () => {
  expect(readWranglerConfig().observability).toMatchObject({ logs: { invocation_logs: false } });
});

test('a route that is not built says so', async () => {
  const response = await failingWith(notBuilt('The example'));
  expect(response.status).toBe(501);
  expect(await response.json()).toMatchObject({ error: { code: 'not_configured' } });
});

test('each address reaches its own route', () => {
  const ids = (paths: string[]) => paths.map((p) => routeFor(p)?.id);
  expect(
    ids([
      '/__/auth/handler',
      '/__/firebase/init.json',
      CAPTURE_PATHS.post,
      `${CAPTURE_PATHS.inbox}/some-id`,
      CAPTURE_PATHS.tokens,
      CALENDAR_PATHS.feed('some-token'),
      CALENDAR_PATHS.subscription,
      '/api/push/key',
      '/api/snapshots/1',
      AI_PATHS.dining,
    ]),
  ).toEqual([
    'auth-proxy',
    'auth-proxy',
    'capture',
    'capture',
    'capture',
    'calendar',
    'calendar',
    'push',
    'snapshots',
    'ai',
  ]);
  expect(ids(['/api/capturex', '/api', '/'])).toEqual([undefined, undefined, undefined]);
});

test('every route address is one that wrangler sends to the Worker first', () => {
  const first = readWranglerConfig().assets.run_worker_first.map((p) => p.replace(/\*$/, ''));
  for (const path of ROUTES.flatMap((r) => r.paths))
    expect(
      first.some((prefix) => path.startsWith(prefix)),
      path,
    ).toBe(true);
});

test('route and job ids are unique', () => {
  for (const ids of [ROUTES.map((r) => r.id), JOBS.map((j) => j.id)])
    expect(new Set(ids).size).toBe(ids.length);
});

test('a failing job does not stop the next one, and the run still fails', async () => {
  const ran: string[] = [];
  const job = (id: string, fails = false) => ({
    id,
    run: () => {
      ran.push(id);
      return fails ? Promise.reject(new Error(id)) : Promise.resolve();
    },
  });
  await expect(runJobs({} as Env, new Date(0), [job('a', true), job('b')])).rejects.toThrow(
    'Some daily jobs failed',
  );
  expect(ran).toEqual(['a', 'b']);
});

describe('the households of a daily run', () => {
  const home = { id: 'home', data: {} } as StoredHousehold;
  const reader = (id: string, seen: unknown[]): WorkerJob => ({
    id,
    run: async ({ households }) => {
      seen.push(await households());
    },
  });

  test('are read once, for all jobs, and only when one asks', async () => {
    const read = vi.fn(() => Promise.resolve([home]));
    await runJobs({} as Env, new Date(0), [{ id: 'idle', run: () => Promise.resolve() }], read);
    expect(read).not.toHaveBeenCalled();
    const seen: unknown[] = [];
    await runJobs({} as Env, new Date(0), [reader('a', seen), reader('b', seen)], read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([[home], [home]]);
  });

  test('without the secrets, a job that needs them is skipped and the run is fine', async () => {
    const seen: unknown[] = [];
    await runJobs({} as Env, new Date(0), [reader('a', seen)]);
    expect(seen).toEqual([]);
  });
});
