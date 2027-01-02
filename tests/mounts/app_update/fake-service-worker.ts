// As much of `navigator.serviceWorker` as the mount uses, with the browser's order of events.
import { vi } from 'vitest';

export class FakeWorker extends EventTarget {
  state: ServiceWorkerState;
  registration: FakeRegistration | undefined;
  postMessage = vi.fn();

  constructor(state: ServiceWorkerState) {
    super();
    this.state = state;
  }

  become(state: ServiceWorkerState): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }

  /** Takes over from the running version. */
  activate(): void {
    const { registration } = this;
    if (!registration) throw new Error('This worker is not being installed');
    registration.waiting = null;
    registration.active = this;
    this.become('activated');
  }
}

export class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  active: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());

  /** A new version starts to install. */
  find(): FakeWorker {
    const worker = new FakeWorker('installing');
    worker.registration = this;
    this.installing = worker;
    const ready = worker.become.bind(worker);
    worker.become = (state) => {
      if (state === 'installed') {
        this.installing = null;
        this.waiting = worker;
      }
      ready(state);
    };
    this.dispatchEvent(new Event('updatefound'));
    return worker;
  }

  /** A new version arrives and waits. */
  install(): FakeWorker {
    const worker = this.find();
    worker.become('installed');
    return worker;
  }
}

export function fakeContainer(registration: FakeRegistration) {
  if (registration.waiting) registration.waiting.registration = registration;
  const container = { register: vi.fn(() => Promise.resolve(registration)) };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
  return container;
}
