import { FirebaseError } from 'firebase/app';

const codeOf = (error: unknown) => (error instanceof FirebaseError ? error.code : undefined);

/** The server said no. Almost every refusal looks like this, also one for a document that isn't there. */
export const isRefusal = (error: unknown) =>
  codeOf(error) === 'permission-denied' || codeOf(error) === 'not-found';

export const isDenied = (error: unknown) => codeOf(error) === 'permission-denied';

export const isOffline = (error: unknown) => codeOf(error) === 'unavailable';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** For a question to the server that follows an answer from it: a connection that just broke is likely to be back. */
export async function withRetries<T>(ask: () => Promise<T>, waits = [500, 2_000, 5_000]) {
  for (const wait of waits) {
    try {
      return await ask();
    } catch (error) {
      if (!isOffline(error)) throw error;
      await pause(wait);
    }
  }
  return ask();
}
