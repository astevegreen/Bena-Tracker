// `pnpm test:rules`: runs the rules tests with a Firestore emulator of their own, on ports that are free right now, so
// that several worktrees can test at once. firebase-tools looks for a free port for some emulators, but stops when
// Firestore's is taken. The rest of firebase.json, the rules included, is used as it is.
//
// It decides whether the rules tests count, so anything but a run with a passed test and no failed one ends with an
// error. Words after the command go to Vitest: `pnpm test:rules ledger` runs one file.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');
const HOST = '127.0.0.1';
// Nothing with a space or a quote: the command goes through two shells.
const WORD = /^[\w./:=-]+$/;

/** All are held until the last is known, so that no two are the same. */
async function freePorts(count) {
  const servers = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((resolve, reject) => {
          const server = createServer();
          server.once('error', reject);
          server.listen(0, HOST, () => resolve(server));
        }),
    ),
  );
  const ports = servers.map((server) => server.address().port);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return ports;
}

/** Every process as [id, command line]. */
function processes() {
  const [program, ...args] =
    process.platform === 'win32'
      ? [
          'powershell',
          '-NoProfile',
          '-Command',
          '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }',
        ]
      : ['ps', '-ww', '-eo', 'pid=,args='];
  const listed = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 2 ** 26 });
  if (listed.status !== 0) throw new Error('Could not list the processes.');
  return [...listed.stdout.matchAll(/^ *(\d+) (.*)$/gm)].map((m) => [Number(m[1]), m[2]]);
}

/**
 * The processes of one run. The emulator and the CLI are both started with a path in the run's own folder, whose name
 * no other run has, so this never finds another worktree's. What it finds is killed, so it takes a whole name only: an
 * empty one would match every process there is.
 */
export function processesOf(name) {
  if (!/^bena-emulator-\w{6}$/.test(name)) throw new Error(`Not the name of a run: "${name}"`);
  return processes().flatMap(([pid, line]) =>
    line.includes(name) && pid !== process.pid ? [pid] : [],
  );
}

function stop(name) {
  for (const pid of processesOf(name)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch (error) {
      // It ended by itself meanwhile.
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

/** Whether Vitest says that tests ran and all passed. No report: it never got that far. */
function allPassed(report) {
  try {
    const { success, numPassedTests, numFailedTests } = JSON.parse(readFileSync(report, 'utf8'));
    return success === true && numPassedTests > 0 && numFailedTests === 0;
  } catch {
    return false;
  }
}

/**
 * Runs the command, and resolves with its exit code: 0 only when tests ran and all passed. When `signal` aborts, it
 * stops what it started. `onStart` gets the name that `processesOf` takes.
 */
export async function runWithEmulator(command, { signal, onStart, env = process.env } = {}) {
  const config = JSON.parse(readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
  const [port, websocketPort, hub, logging] = await freePorts(4);
  config.emulators = {
    ...config.emulators,
    firestore: { ...config.emulators.firestore, host: HOST, port, websocketPort },
    hub: { host: HOST, port: hub },
    logging: { host: HOST, port: logging },
  };

  // The CLI looks for the rules next to its config file, so both go into a folder of their own. Inside the checkout,
  // for a relative path: an absolute one may have spaces. The CLI also runs there, with its temporary files, since it
  // writes a log where it runs and a note about itself among those. Of two runs that share them and end together, one
  // fails on a file that the other has just deleted. It keeps its settings there too (XDG_CONFIG_HOME), which it writes
  // again as it ends: on Windows, of two runs that write the one file at once, one fails.
  const cache = path.join(ROOT, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(path.join(cache, 'bena-emulator-'));
  const name = path.basename(dir);
  const report = path.join(dir, 'report.json');
  try {
    copyFileSync(path.join(ROOT, config.firestore.rules), path.join(dir, 'firestore.rules'));
    config.firestore = { rules: 'firestore.rules' };
    writeFileSync(path.join(dir, 'firebase.json'), JSON.stringify(config));
    const temporary = path.join(dir, 'tmp');
    mkdirSync(temporary);
    if (signal?.aborted) return 1;

    const reporters = `--reporter=default --reporter=json --outputFile.json=node_modules/.cache/${name}/report.json`;
    const child = spawn(
      `firebase emulators:exec --only firestore --project demo-bena-tracker --config ../${name}/firebase.json "cd ../../.. && ${command} ${reporters}"`,
      {
        cwd: dir,
        shell: true,
        stdio: 'inherit',
        env: {
          ...env,
          TMPDIR: temporary,
          TEMP: temporary,
          TMP: temporary,
          XDG_CONFIG_HOME: temporary,
        },
      },
    );
    const ended = new Promise((resolve) => {
      child.once('error', () => resolve(1));
      // No code: a signal killed it.
      child.once('exit', (code) => resolve(code ?? 1));
    });
    signal?.addEventListener('abort', () => stop(name), { once: true });
    onStart?.(name);

    const code = await ended;
    if (code !== 0) return code;
    if (signal?.aborted) return 1;
    if (allPassed(report)) return 0;
    console.error('No rules test passed, so this run proves nothing.');
    return 1;
  } finally {
    // The CLI stops the emulator when it ends well. When it was killed, the emulator is still there.
    stop(name);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

if (import.meta.main) {
  const [command = '', ...words] = process.argv.slice(2);
  const all = [...command.split(' '), ...words];
  if (!command.startsWith('vitest run ') || !all.every((word) => WORD.test(word))) {
    console.error('Usage: node tests/rules/with-emulator.mjs "vitest run <options>" [<options>]');
    process.exit(2);
  }
  const interrupted = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'])
    process.on(name, () => interrupted.abort());
  process.exitCode = await runWithEmulator(all.join(' '), { signal: interrupted.signal });
}
