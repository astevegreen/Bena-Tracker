// Keeps one tab from finishing an old sign-out while another tab signs someone in: both use the same account and copy.
const NAME = 'bena:google';

// Missing in old browsers and without https. Then it is as if there were one tab.
const locks = () => (navigator as { locks?: LockManager }).locks;

/** Several tabs may sign in side by side. */
export async function whileSigningIn<T>(work: () => Promise<T>): Promise<T> {
  const manager = locks();
  return manager ? await manager.request(NAME, { mode: 'shared' }, work) : work();
}

/** Doesn't wait: `undefined` when a tab is signing in, or is cleaning up already. */
export async function unlessSigningIn<T>(work: () => Promise<T>): Promise<T | undefined> {
  const manager = locks();
  if (!manager) return work();
  return manager.request(NAME, { ifAvailable: true }, async (lock) => (lock ? work() : undefined));
}
