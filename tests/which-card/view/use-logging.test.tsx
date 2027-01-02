import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { watchBenefitStates } from '../../../src/data/benefit-states.ts';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { BenefitState } from '../../../src/shared/ledger/states.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import { useLogging } from '../../../src/which-card/use-logging.ts';
import { freezeToday, testSession } from '../../app/session.tsx';
import { catalog, household } from '../fixture.ts';

beforeEach(() => {
  freezeToday('2030-04-01T12:00:00Z');
});
afterEach(() => {
  vi.useRealTimers();
});

test('a credit of a period that has just ended is not logged', () => {
  const session = testSession(household());
  let states: readonly BenefitState[] = [];
  // As they were before the month turned.
  watchBenefitStates(session.repository, catalog, '2030-03-31').watch((value) => {
    states = value;
  })();
  const stale = states.find((state) => state.benefit.name === 'Dining credit');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: () => Promise.resolve() }}>
        {children}
      </SessionProvider>
    </ToastProvider>
  );
  const { result } = renderHook(() => useLogging(), { wrapper });

  expect(stale && result.current?.credit(stale, 1_000)).toBe(false);
  let claims = 0;
  session.repository.ledger.since('2029-01-01').watch((events) => {
    claims = events.length;
  })();
  expect(claims).toBe(0);
});
