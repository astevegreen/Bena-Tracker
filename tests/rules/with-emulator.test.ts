// The launcher decides whether the rules tests count, so each way in which they can fail to run must fail the check.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { waitFor } from './wait-for-emulator.mjs';
import { claimPorts, processesOf, runWithEmulator } from './with-emulator.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
const LAUNCHER = path.join(import.meta.dirname, 'with-emulator.mjs');
const TESTS = 'vitest run --project rules';

/** Without what this run's own Vitest and emulator put there. */
function cleanEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const own = Object.entries(process.env).filter(([key]) => !/^(VITEST|FIRE|LAUNCHER_)/.test(key));
  return { ...Object.fromEntries(own), ...extra };
}

interface Result {
  code: number | null;
  output: string;
}
function run(command: string, env: NodeJS.ProcessEnv, shell: boolean): Promise<Result> {
  const [program = '', ...args] = shell ? [command] : [process.execPath, LAUNCHER, command];
  const child = spawn(program, args, { cwd: ROOT, env, shell });
  let output = '';
  child.stdout.on('data', (data) => (output += String(data)));
  child.stderr.on('data', (data) => (output += String(data)));
  return new Promise((resolve) => {
    child.on('close', (code) => resolve({ code, output }));
  });
}

const dir = mkdtempSync(path.join(tmpdir(), 'bena-launcher-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.concurrent('pnpm test:rules', () => {
  const probe = (kind: string) =>
    run('pnpm test:rules launcher-probe', cleanEnv({ LAUNCHER_PROBE: kind }), true);

  test('succeeds when the tests pass', { timeout: 90_000 }, async ({ expect }) => {
    const { code, output } = await probe('pass');
    expect(code, output).toBe(0);
  });

  test('fails when a test fails', { timeout: 90_000 }, async ({ expect }) => {
    const { code, output } = await probe('fail');
    expect(output).toContain('fails on purpose');
    expect(code, output).not.toBe(0);
  });

  test('fails when every test was skipped', { timeout: 90_000 }, async ({ expect }) => {
    const { code, output } = await probe('none');
    expect(output).toContain('this run proves nothing');
    expect(code, output).not.toBe(0);
  });

  test('stopped halfway, fails and leaves no process', { timeout: 90_000 }, async ({ expect }) => {
    const interrupted = new AbortController();
    const started = path.join(dir, 'started');
    let name = '';
    const running = runWithEmulator(`${TESTS} launcher-probe`, {
      signal: interrupted.signal,
      env: cleanEnv({ LAUNCHER_PROBE: 'hang', LAUNCHER_PROBE_FILE: started }),
      onStart: (run_) => (name = run_),
    });
    // A test is running, so the emulator is up too.
    await expect.poll(() => existsSync(started), { timeout: 60_000 }).toBe(true);
    expect(processesOf(name).length).toBeGreaterThan(2);
    interrupted.abort();
    expect(await running).not.toBe(0);
    expect(processesOf(name)).toEqual([]);
  });
});

// A `firebase` that does what LAUNCHER_STUB says instead of starting an emulator.
describe('when the CLI', () => {
  beforeAll(() => {
    writeFileSync(path.join(dir, 'stub.mjs'), 'await import(process.env.LAUNCHER_STUB);');
    writeFileSync(path.join(dir, 'firebase.cmd'), '@node "%~dp0stub.mjs" %*\r\n');
    writeFileSync(
      path.join(dir, 'firebase'),
      '#!/bin/sh\nexec node "$(dirname "$0")/stub.mjs" "$@"\n',
    );
    chmodSync(path.join(dir, 'firebase'), 0o755);
  });

  const withStub = (code: string) => {
    const key = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
    const env = cleanEnv({
      LAUNCHER_STUB: `data:text/javascript,${encodeURIComponent(code)}`,
      [key]: `${dir}${path.delimiter}${process.env[key] ?? ''}`,
    });
    return run(TESTS, env, false);
  };

  test('ends well without running anything, the run fails', async () => {
    const { code, output } = await withStub('process.exit(0)');
    expect(output).toContain('this run proves nothing');
    expect(code).toBe(1);
  });

  test('runs, it shares no folder with another run', async () => {
    const places =
      "console.log('in', process.cwd()); console.log('tmp', (await import('node:os')).tmpdir())";
    const [one, two] = await Promise.all([withStub(places), withStub(places)]);
    const found = [one, two].flatMap(({ output }) => [
      /^in .*[\\/](bena-emulator-\w{6})\r?$/m.exec(output)?.[1],
      /^tmp .*[\\/](bena-emulator-\w{6})[\\/]tmp\r?$/m.exec(output)?.[1],
    ]);
    expect(found[0], one.output).toBeDefined();
    expect(found[2], two.output).toBeDefined();
    expect(found).toEqual([found[0], found[0], found[2], found[2]]);
    expect(found[0]).not.toBe(found[2]);
  });

  test('stops before the tests end, the end of the emulator log is shown', async () => {
    const { code, output } = await withStub(
      "(await import('node:fs')).writeFileSync('firestore-debug.log', 'why it stopped'); process.exit(1)",
    );
    expect(output).toContain('why it stopped');
    expect(code).toBe(1);
  });

  test('fails, its exit code is passed on', async () => {
    expect((await withStub('process.exit(7)')).code).toBe(7);
  });

  test('is killed, the run fails', async () => {
    expect((await withStub("process.kill(process.pid, 'SIGKILL')")).code).toBeGreaterThan(0);
  });

  // Windows has no signals to send: there, only the console's Ctrl+C reaches the handler.
  test.skipIf(process.platform === 'win32')('hangs, a signal ends the run as failed', async () => {
    const env = cleanEnv({
      LAUNCHER_STUB: `data:text/javascript,${encodeURIComponent("console.log('up');setInterval(()=>{},1e3)")}`,
      PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`,
    });
    const child = spawn(process.execPath, [LAUNCHER, TESTS], { cwd: ROOT, env });
    await new Promise((resolve) => child.stdout.once('data', resolve));
    child.kill('SIGTERM');
    const [code] = await new Promise<[number | null]>((resolve) => {
      child.once('exit', (...ended) => resolve([ended[0]]));
    });
    expect(code).toBe(1);
  });
});

test('gives runs that start together ports that no other has', async () => {
  const claims = await Promise.all(Array.from({ length: 20 }, () => claimPorts()));
  const ports = claims.flatMap((claim) => claim.ports);
  await Promise.all(claims.map((claim) => claim.release()));
  expect(new Set(ports).size).toBe(80);
  // Below every port that a system hands out by itself.
  expect(Math.max(...ports)).toBeLessThan(32_768);
});

test('waits until the port gives the right answer, and not for ever', async () => {
  const { ports, release } = await claimPorts();
  const url = `http://127.0.0.1:${ports[0]}/`;
  const isOk = (text: string) => text === 'Ok';
  await expect(waitFor('stand-in', url, isOk, 300)).rejects.toThrow('ECONNREFUSED');

  let answer = 'a neighbour';
  const server = createServer((_, response) => response.end(answer));
  const waiting = waitFor('stand-in', url, isOk, 10_000);
  await new Promise((resolve) => setTimeout(resolve, 300));
  server.listen(ports[0] ?? 0, '127.0.0.1');
  await expect(waitFor('stand-in', url, isOk, 300)).rejects.toThrow('something else answered');
  answer = 'Ok';
  await waiting;
  server.closeAllConnections();
  server.close();
  await release();
});

test('never takes a part of a name for a run, since it stops what it finds', () => {
  for (const name of ['', 'bena-emulator-', 'java', 'bena-emulator-abc', 'x bena-emulator-abcdef'])
    expect(() => processesOf(name), name).toThrow('Not the name of a run');
});

test('refuses a command that is not a Vitest run', async () => {
  for (const command of ['', 'echo ok', 'vitest run & echo ok', 'vitest run "x"'])
    expect((await run(command, cleanEnv({}), false)).code, command).toBe(2);
});
