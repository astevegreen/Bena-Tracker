// A signed-in session over made-up data, for tests of the shell, mounts, widgets and settings.
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { App } from '../../src/app/app.tsx';
import { defineSignInMethod, type Session, type SignInMethod } from '../../src/auth/types.ts';
import { createDemoRepository, type DemoRepository } from '../../src/data/demo/repository.ts';
import { createDemoService } from '../../src/data/demo/service.ts';
import { memoryStore } from '../../src/data/demo/storage.ts';
import type { Catalog, CardTemplate, HouseholdData } from '../../src/shared/domain/index.ts';
import { fixtureHousehold, NOW, ROBIN } from '../data/fixture.ts';

const template = (id: string, benefits: CardTemplate['benefits']): CardTemplate => ({
  id,
  name: id,
  issuerId: 'example',
  issuerName: 'Example Bank',
  network: 'visa',
  isBusiness: false,
  countsToward524: false,
  annualFeeCents: 9_500,
  authorizedUserFeeCents: 0,
  foreignTransactionFeePercent: 0,
  earningRates: [
    { id: 'base', categoryIds: ['everything-else'], multiplier: 1, currencyId: 'example-points' },
  ],
  benefits,
  perks: [],
  protections: [],
  loyalty: [],
  sources: [{ url: 'https://bank.example.com/', checkedOn: '2030-01-01' }],
});

/** The products of the fixture household's two cards. The first has a monthly credit of $25. */
export const testCatalog: Catalog = {
  cards: {
    'example/everyday': template('example/everyday', [
      {
        id: 'dining-credit',
        name: 'Dining credit',
        category: 'dining',
        frequency: 'monthly',
        valueCents: 2_500,
      },
    ]),
    'example/travel': template('example/travel', []),
  },
  protections: {},
  loyalty: {},
  currencies: {},
  categories: {},
};

export interface TestSession extends Session {
  repository: DemoRepository;
}

export function testSession(
  data: HouseholdData = fixtureHousehold(),
  over: Partial<Session> = {},
): TestSession {
  const repository = createDemoRepository({
    seed: () => ({ data, memberId: ROBIN, diningSearches: [] }),
    store: memoryStore(),
  });
  return {
    kind: 'household',
    service: createDemoService(),
    signOut: () => repository.close(),
    ...over,
    repository,
  };
}

/** A way to sign in that opens `session`: at the start, or only after a tap. */
export const testMethod = (
  session: Session,
  { resumes = true, ...over }: Partial<SignInMethod> & { resumes?: boolean } = {},
): SignInMethod =>
  defineSignInMethod({
    id: 'test',
    order: 10,
    label: 'Sign in for the test',
    emphasis: 'primary',
    resumeOrder: 10,
    resume: () => Promise.resolve(resumes ? session : null),
    signIn: () => Promise.resolve(session),
    ...over,
  });

/** Opens the app at an address. Mock `src/catalog/index.ts` with `catalogMock` first. */
export function openApp(address: string, session: Session) {
  history.replaceState(null, '', address);
  return render(<App methods={[testMethod(session)]} />);
}

export const catalogMock = () => ({ loadCatalog: () => Promise.resolve(testCatalog) });

/** Stops the calendar on the fixture's day; timers go on. */
export function freezeToday(now: string = NOW) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
}
