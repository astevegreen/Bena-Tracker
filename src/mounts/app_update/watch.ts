// Registers the service worker and says when a newer version of the app is there to switch to.

/** An installed app can stay open for days. A check is one small request, and none is made offline. */
export const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Calls `offer` once, when a version newer than the running one has arrived. `reload` switches to it: nothing
 * reloads unless it is called. Without support, or when registering fails, it does nothing.
 * Returns the way to stop.
 */
export function watchForUpdate(offer: (reload: () => void) => void): () => void {
  const container = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
  if (!container) return () => undefined;

  const stopped = new AbortController();
  const { signal } = stopped;
  let timer: ReturnType<typeof setInterval> | undefined;
  let offered = false;
  let accepted = false;
  let reloaded = false;

  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  };

  const accept = (registration: ServiceWorkerRegistration, arrived: ServiceWorker) => {
    if (accepted) return;
    accepted = true;
    const next = registration.waiting;
    // None waits when another tab has switched already: this page only has to catch up.
    if (!next || arrived.state === 'activated') return reload();
    // By `activated` the new worker controls this page. A page that none controls hears it too.
    next.addEventListener('statechange', () => {
      if (next.state === 'activated' || next.state === 'redundant') reload();
    });
    next.postMessage({ type: 'SKIP_WAITING' });
  };

  const arrived = (registration: ServiceWorkerRegistration, worker: ServiceWorker) => {
    // The first install has no older version to replace: nothing to offer.
    if (offered || signal.aborted || !registration.active || registration.active === worker) return;
    offered = true;
    offer(() => accept(registration, worker));
  };

  const follow = (registration: ServiceWorkerRegistration, worker: ServiceWorker | null) => {
    worker?.addEventListener(
      'statechange',
      () => {
        if (worker.state === 'installed') arrived(registration, worker);
      },
      { signal },
    );
  };

  const keepChecking = (registration: ServiceWorkerRegistration) => {
    let checkedAt = Date.now();
    const check = () => {
      if (document.hidden || !navigator.onLine || Date.now() - checkedAt < CHECK_EVERY_MS) return;
      checkedAt = Date.now();
      // A failed check is tried again later.
      void registration.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', check, { signal });
    timer = setInterval(check, CHECK_EVERY_MS);
  };

  const register = async () => {
    const registration = await container.register('/sw.js', { scope: '/' });
    if (signal.aborted) return;
    registration.addEventListener(
      'updatefound',
      () => follow(registration, registration.installing),
      { signal },
    );
    follow(registration, registration.installing);
    if (registration.waiting) arrived(registration, registration.waiting);
    keepChecking(registration);
  };

  const start = () => void register().catch(() => undefined);
  // Not before the page has loaded, so that downloading the app doesn't slow the first visit.
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true, signal });

  return () => {
    stopped.abort();
    clearInterval(timer);
  };
}
