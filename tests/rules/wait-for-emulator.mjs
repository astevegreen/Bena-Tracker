// Runs between the emulator's start and the tests. The CLI takes any answer on a port for a start, so the tests could
// begin before the emulator or its hub listens, and be refused. This waits for each to give its own answer, and ends
// with an error when one doesn't in time. The launcher gives it the run's name, by which it finds what to stop.
import { setTimeout as sleep } from 'node:timers/promises';

const LIMIT_MS = 60_000;

/** Resolves once what answers at `url` is ready: `isReady` says so of the answer's text. */
export async function waitFor(name, url, isReady, limit = LIMIT_MS) {
  const end = Date.now() + limit;
  for (;;) {
    let last;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      const text = await response.text();
      if (response.ok && isReady(text)) return;
      last = `something else answered, with status ${response.status}`;
    } catch (error) {
      last = error.cause?.message ?? error.message;
    }
    if (Date.now() >= end)
      throw new Error(`The ${name} at ${url} was not ready within ${limit} ms: ${last}`);
    await sleep(100);
  }
}

/** The hub's list of what runs, once the Firestore emulator is in it. */
const listsFirestore = (text) => {
  try {
    return 'firestore' in JSON.parse(text);
  } catch {
    return false;
  }
};

if (import.meta.main) {
  // `firebase emulators:exec` sets both.
  const { FIRESTORE_EMULATOR_HOST: store, FIREBASE_EMULATOR_HUB: hub } = process.env;
  try {
    if (!store || !hub) throw new Error('The CLI did not say where the emulator and its hub are.');
    await waitFor('Firestore emulator', `http://${store}/`, (text) => text.trim() === 'Ok');
    await waitFor('emulator hub', `http://${hub}/emulators`, listsFirestore);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
