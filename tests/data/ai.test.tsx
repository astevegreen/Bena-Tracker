import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { shownAiStatus, useAiQuestion, useAiStatus } from '../../src/data/ai.ts';
import type { HouseholdService } from '../../src/data/service.ts';
import { SessionProvider } from '../../src/data/session-context.tsx';
import { ServiceError, type AiStatus, type ServiceErrorCode } from '../../src/shared/api/index.ts';
import { testCatalog, testSession } from '../app/session.tsx';
import { aiService, later, OFF, ON } from './ai-service.ts';

afterEach(() => {
  vi.useRealTimers();
});

const inSession = (service: HouseholdService) => {
  const session = testSession(undefined, { service });
  return ({ children }: { children: ReactNode }) => (
    <SessionProvider value={{ session, catalog: testCatalog, signOut: session.signOut }}>
      {children}
    </SessionProvider>
  );
};

const settle = () => act(async () => undefined);

test('the status is asked once for every screen', async () => {
  const { service, ai } = aiService(ON, {});
  const wrapper = inSession(service);
  const first = renderHook(useAiStatus, { wrapper });
  expect(first.result.current).toEqual(OFF);
  await settle();
  expect(first.result.current).toEqual(ON);
  const second = renderHook(useAiStatus, { wrapper });
  await settle();
  expect(second.result.current).toEqual(ON);
  expect(ai.status).toHaveBeenCalledTimes(1);
});

test('no answer, or a strange one, means no AI; being online again asks again', async () => {
  let answer: () => Promise<AiStatus> = () => Promise.reject(new ServiceError('offline', 'x'));
  const { service, ai } = aiService(() => answer(), {});
  const { result } = renderHook(useAiStatus, { wrapper: inSession(service) });
  await settle();
  expect(result.current).toEqual(OFF);

  answer = () => Promise.resolve(null as unknown as AiStatus);
  await act(async () => void window.dispatchEvent(new Event('online')));
  expect(result.current).toEqual(OFF);

  answer = () => Promise.resolve(ON);
  await act(async () => void window.dispatchEvent(new Event('online')));
  expect(result.current).toEqual(ON);
  expect(ai.status).toHaveBeenCalledTimes(3);
});

test('a screen that was told nothing hears it when another one is', async () => {
  let answer: () => Promise<AiStatus> = () => Promise.reject(new ServiceError('unavailable', 'x'));
  const { service } = aiService(() => answer(), {});
  const wrapper = inSession(service);
  const first = renderHook(useAiStatus, { wrapper });
  await settle();
  expect(await shownAiStatus(service.ai)).toEqual(OFF);
  answer = () => Promise.resolve(ON);
  renderHook(useAiStatus, { wrapper });
  await settle();
  expect(first.result.current).toEqual(ON);
  expect(await shownAiStatus(service.ai)).toEqual(ON);
});

const asking = (send: (question: string) => Promise<string>) => {
  const { service } = aiService(ON, {});
  return renderHook(() => useAiQuestion<string, string>((_ai, question) => send(question), 1000), {
    wrapper: inSession(service),
  });
};

test('a newer question drops the older answer, whichever comes first', async () => {
  const answers = { one: later<string>(), two: later<string>() };
  const { result } = asking((question) => answers[question as 'one' | 'two'].promise);
  act(() => result.current.ask('one'));
  act(() => result.current.ask('two'));
  await act(async () => answers.two.resolve('second'));
  await act(async () => answers.one.resolve('first'));
  expect(result.current.asked).toEqual({ status: 'answered', question: 'two', answer: 'second' });
});

test('it gives up after the cutoff, and a later answer changes nothing', async () => {
  vi.useFakeTimers();
  const answer = later<string>();
  const { result } = asking(() => answer.promise);
  act(() => result.current.ask('one'));
  await act(() => vi.advanceTimersByTimeAsync(999));
  expect(result.current.asked?.status).toBe('asking');
  await act(() => vi.advanceTimersByTimeAsync(1));
  const failed = { status: 'failed', question: 'one', reason: 'AI gave no answer this time.' };
  expect(result.current.asked).toEqual(failed);
  await act(async () => answer.resolve('late'));
  expect(result.current.asked).toEqual(failed);
});

test.each<[ServiceErrorCode, RegExp]>([
  ['limit_reached', /used up.*tomorrow/],
  ['offline', /no connection/],
  ['invalid', /can’t use these words/],
  ['unavailable', /no answer/],
  ['not_configured', /no answer/],
  ['unauthenticated', /no answer/],
])('%s is said in plain words, and is not asked again', async (code, words) => {
  const send = vi.fn(() => Promise.reject(new ServiceError(code, 'Not for the screen')));
  const { result } = asking(send);
  await act(async () => result.current.ask('one'));
  const { asked } = result.current;
  expect(asked?.status === 'failed' && asked.reason).toMatch(words);
  expect(send).toHaveBeenCalledTimes(1);
});
