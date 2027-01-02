// A service whose AI answers what a test says. Everything else is the demo's.
import { vi } from 'vitest';
import { createDemoService } from '../../src/data/demo/service.ts';
import type { AiService, HouseholdService } from '../../src/data/service.ts';
import type { AiStatus } from '../../src/shared/api/index.ts';

export const ON: AiStatus = { enabled: true, dining: true };
export const OFF: AiStatus = { enabled: false, dining: false };

const unexpected = () => Promise.reject(new Error('This test expects no such question'));

export function aiService(status: AiStatus | (() => Promise<AiStatus>), over: Partial<AiService>) {
  const ai = {
    status: vi.fn(typeof status === 'function' ? status : () => Promise.resolve(status)),
    interpretPurchase: vi.fn(over.interpretPurchase ?? unexpected),
    matchCoverage: vi.fn(over.matchCoverage ?? unexpected),
    discoverDining: vi.fn(over.discoverDining ?? unexpected),
  };
  const service: HouseholdService = { ...createDemoService(), ai };
  return { service, ai };
}

/** A promise that a test settles when it likes. */
export function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
