// Runs a command with the Firestore emulator beside it, on ports that are free right now, so that several worktrees
// can test at once: node tests/rules/with-emulator.mjs "<command>". firebase-tools looks for a free port for some
// emulators, but stops when Firestore's is taken. The rest of firebase.json, the rules included, is used as it is.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');
const HOST = '127.0.0.1';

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

const command = process.argv[2];
if (!command || command.includes('"')) {
  console.error('Usage: node tests/rules/with-emulator.mjs "<command without double quotes>"');
  process.exit(2);
}

const config = JSON.parse(readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
const [port, websocketPort, hub, logging] = await freePorts(4);
config.emulators = {
  ...config.emulators,
  firestore: { ...config.emulators.firestore, host: HOST, port, websocketPort },
  hub: { host: HOST, port: hub },
  logging: { host: HOST, port: logging },
};

// The CLI looks for the rules next to its config file, so both go into a folder of their own.
const dir = mkdtempSync(path.join(tmpdir(), 'bena-emulator-'));
copyFileSync(path.join(ROOT, config.firestore.rules), path.join(dir, 'firestore.rules'));
config.firestore = { rules: 'firestore.rules' };
const configFile = path.join(dir, 'firebase.json');
writeFileSync(configFile, JSON.stringify(config));

const child = spawn(
  `firebase emulators:exec --only firestore --project demo-bena-tracker --config "${configFile}" "${command}"`,
  { cwd: ROOT, shell: true, stdio: 'inherit' },
);
// The terminal sends Ctrl+C to the emulator too. Wait for it to stop, then tidy up.
process.on('SIGINT', () => {});
child.on('exit', (code) => {
  rmSync(dir, { recursive: true, force: true });
  process.exitCode = code ?? 1;
});
