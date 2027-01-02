import '../../ui/helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import { ServiceError, type AiStatus, type CoverageAnswer } from '../../../src/shared/api/index.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import { likelyRules } from '../../../src/widgets/perks_directory/coverage-ai.tsx';
import widget from '../../../src/widgets/perks_directory/index.tsx';
import { freezeToday, testSession } from '../../app/session.tsx';
import { aiService, later, OFF, ON } from '../../data/ai-service.ts';
import { catalog, household } from './fixture.ts';

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

const ranked = (...rules: [string, number][]): CoverageAnswer => ({
  rules: rules.map(([ruleId, probability]) => ({ ruleId, probability })),
});

const ASK = 'Ask AI which rules may fit';
const PLAIN = 'Show the plain search';

const tap = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const type = (value: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText('What happened'), { target: { value } });
  });
const listed = () => screen.queryAllByRole('heading', { level: 4 }).map((h) => h.textContent);

async function open(
  matchCoverage: () => Promise<CoverageAnswer> = () =>
    Promise.resolve(ranked(['cell-phone', 0.9], ['trip-delay', 0.1])),
  status: AiStatus = ON,
) {
  const { service, ai } = aiService(status, { matchCoverage });
  const session = testSession(household(), { service });
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  await act(async () => undefined);
  await tap('Coverage Check');
  return ai;
}

test('only likely rules that were asked about are kept, best first', () => {
  const answer = ranked(['a', 0.3], ['made-up', 0.9], ['b', 0.8], ['c', 0.29]);
  expect(likelyRules(answer, ['a', 'b', 'c']).map(({ ruleId }) => ruleId)).toEqual(['b', 'a']);
});

test('without AI the search is the plain one, with no word about AI', async () => {
  const ai = await open(undefined, { ...OFF, dining: true });
  await type('delayed flight');
  expect(listed()).toEqual(['Trip delay']);
  expect(screen.queryByRole('button', { name: ASK })).toBeNull();
  expect(document.body.textContent).not.toMatch(/\bAI\b|Google/);
  expect(ai.matchCoverage).not.toHaveBeenCalled();
});

test('typing asks nothing; the button does, once, without the card’s name', async () => {
  const ai = await open();
  expect(screen.queryByRole('button', { name: ASK })).toBeNull();
  await type('summit reserve dropped it in water');
  expect(listed()).toEqual([]);
  expect(ai.matchCoverage).not.toHaveBeenCalled();
  expect(screen.getByText(/to Google\. Leave out anything private/)).toBeDefined();

  const button = screen.getByRole('button', { name: ASK });
  button.focus();
  await tap(ASK);
  expect(ai.matchCoverage.mock.calls).toEqual([
    [{ scenario: 'dropped it in water', ruleIds: ['trip-delay', 'cell-phone'] }],
  ]);
  // The unlikely rule is left out.
  expect(listed()).toEqual(['Cell phone protection']);
  expect(screen.getByText(/Sorted by AI.*doesn’t say what is covered/)).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: PLAIN }));
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations).toEqual([]);

  await tap(PLAIN);
  expect(listed()).toEqual([]);
  await tap('Show the AI’s order');
  expect(listed()).toEqual(['Cell phone protection']);
  expect(ai.matchCoverage).toHaveBeenCalledTimes(1);
});

test('the plain search shows while it is waited for, and a second tap asks nothing', async () => {
  const slow = later<CoverageAnswer>();
  const ai = await open(() => slow.promise);
  await type('delayed flight');
  await tap(ASK);
  await tap('Asking AI…');
  expect(listed()).toEqual(['Trip delay']);
  expect(ai.matchCoverage).toHaveBeenCalledTimes(1);

  // Other words are another question: this answer isn't theirs.
  await type('cracked screen');
  await act(async () => slow.resolve(ranked(['trip-delay', 0.9])));
  expect(listed()).toEqual(['Cell phone protection']);
  expect(screen.getByRole('button', { name: ASK })).toBeDefined();
});

test('an answer without a likely or known rule leaves the plain search', async () => {
  const ai = await open(() => Promise.resolve(ranked(['made-up', 0.9], ['cell-phone', 0.1])));
  await type('delayed flight');
  await tap(ASK);
  expect(listed()).toEqual(['Trip delay']);
  expect(screen.getByText(/AI found no rule about this/)).toBeDefined();
  await tap(ASK);
  expect(ai.matchCoverage).toHaveBeenCalledTimes(1);
});

test.each([
  ['limit_reached', /used up/],
  ['offline', /no connection/],
  ['unavailable', /no answer/],
] as const)('%s is said, and the plain search stays', async (code, words) => {
  const ai = await open(() => Promise.reject(new ServiceError(code, 'x')));
  await type('delayed flight');
  await tap(ASK);
  expect(screen.getAllByText(words)).toHaveLength(1);
  expect(listed()).toEqual(['Trip delay']);
  expect(ai.matchCoverage).toHaveBeenCalledTimes(1);
  await type('cracked screen');
  expect(screen.queryByText(words)).toBeNull();
});
