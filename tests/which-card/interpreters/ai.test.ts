import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type * as AiModule from '../../../src/data/ai.ts';
import { shownAiStatus } from '../../../src/data/ai.ts';
import { ServiceError, type AiStatus, type PurchaseAnswer } from '../../../src/shared/api/index.ts';
import type { SpendCategory } from '../../../src/shared/domain/index.ts';
import interpreter, { helpful } from '../../../src/which-card/interpreters/ai.ts';
import { aiService, later, OFF, ON } from '../../data/ai-service.ts';

vi.mock('../../../src/data/ai.ts', async (original) => ({
  ...(await original<typeof AiModule>()),
  shownAiStatus: vi.fn(),
}));

const category = (id: string, parentId?: string): SpendCategory => ({
  id,
  name: id,
  keywords: [],
  order: 1,
  ...(parentId ? { parentId } : {}),
});
const categories = [
  category('travel'),
  category('flights', 'travel'),
  category('movies'),
  category('dining'),
  category('everything-else'),
];

const answer = (probabilities: Record<string, number>): PurchaseAnswer => ({
  categories: Object.entries(probabilities).map(([categoryId, probability]) => ({
    categoryId,
    probability,
  })),
});

describe('what of an answer helps', () => {
  const ids = (probabilities: Record<string, number>) =>
    helpful(answer(probabilities), categories)?.categoryIds ?? [];

  test('every likely category, most likely first', () => {
    expect(ids({ dining: 0.35, movies: 0.5, flights: 0.1 })).toEqual(['movies', 'dining']);
  });
  test('nothing, when even the best one is unlikely', () => {
    expect(ids({ movies: 0.2, dining: 0.15 })).toEqual([]);
    expect(ids({})).toEqual([]);
  });
  test('the narrower of two that are both likely, with its own probability', () => {
    expect(helpful(answer({ travel: 0.5, flights: 0.4 }), categories)).toEqual({
      categoryIds: ['flights'],
      probability: 0.4,
    });
    expect(ids({ travel: 0.8, flights: 0.1 })).toEqual(['travel']);
  });
  test('what every purchase earns only when it is the best', () => {
    expect(ids({ movies: 0.5, 'everything-else': 0.4 })).toEqual(['movies']);
    expect(ids({ 'everything-else': 0.9 })).toEqual(['everything-else']);
  });
  test('only categories that the app knows', () => {
    expect(ids({ 'made-up': 0.9, constructor: 0.9, movies: 0.6 })).toEqual(['movies']);
    expect(ids({ movies: Number.NaN })).toEqual([]);
  });
});

describe('asking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-03-15T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const MOVIES = answer({ movies: 0.9 });
  const LIMIT = new ServiceError('limit_reached', 'x');
  const open = (
    interpretPurchase: () => Promise<PurchaseAnswer> = () => Promise.resolve(MOVIES),
    status = ON,
  ) => {
    const { service, ai } = aiService(status, { interpretPurchase });
    vi.mocked(shownAiStatus).mockResolvedValue(status);
    const ask = (phrase: string, signal = new AbortController().signal) =>
      interpreter.interpret({ phrase, categories, service, signal });
    return { ask, ai };
  };

  test('a deployment without AI is asked nothing', async () => {
    const { ask, ai } = open(undefined, { ...OFF, dining: true });
    expect(await ask('xylophone')).toBeNull();
    expect(ai.interpretPurchase).not.toHaveBeenCalled();
  });

  test('a phrase is sent as typed, and once: a second look costs nothing', async () => {
    const { ask, ai } = open();
    expect(await ask('Xylophone')).toEqual({ categoryIds: ['movies'], probability: 0.9 });
    expect(await ask('xylophone ')).toEqual({ categoryIds: ['movies'], probability: 0.9 });
    expect(ai.interpretPurchase.mock.calls).toEqual([[{ phrase: 'Xylophone' }]]);
  });

  test('half a word, or a text too long for the Worker, is not sent', async () => {
    const { ask, ai } = open();
    expect(await ask('xy')).toBeNull();
    expect(await ask('x'.repeat(201))).toBeNull();
    expect(ai.interpretPurchase).not.toHaveBeenCalled();
  });

  test('a failure is no answer, and the phrase may be asked again when it is typed again', async () => {
    const { ask, ai } = open(() => Promise.reject(new ServiceError('unavailable', 'x')));
    expect(await ask('xylophone')).toBeNull();
    expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
    ai.interpretPurchase.mockResolvedValue(MOVIES);
    expect(await ask('xylophone')).toMatchObject({ categoryIds: ['movies'] });
  });

  test('a used-up day is said once, and nothing more is asked until the next one', async () => {
    const { ask, ai } = open(() => Promise.reject(LIMIT));
    await expect(ask('xylophone')).rejects.toBe(LIMIT);
    expect(await ask('marimba')).toBeNull();
    vi.setSystemTime(new Date('2030-03-16T07:59:00Z'));
    expect(await ask('marimba')).toBeNull();
    expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2030-03-16T08:00:00Z'));
    ai.interpretPurchase.mockResolvedValue(MOVIES);
    expect(await ask('marimba')).toMatchObject({ categoryIds: ['movies'] });
  });

  test('a limit met for a phrase that is gone is left for the next one to say', async () => {
    const slow = later<PurchaseAnswer>();
    const { ask, ai } = open(() => slow.promise);
    const gone = new AbortController();
    const first = ask('xylophone', gone.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
    gone.abort();
    slow.reject(LIMIT);
    expect(await first).toBeNull();
    ai.interpretPurchase.mockRejectedValue(LIMIT);
    await expect(ask('marimba')).rejects.toBe(LIMIT);
  });

  test('the cutoff covers the wait before it too, and nothing is sent after it', async () => {
    const slow = later<AiStatus>();
    const { ask, ai } = open();
    vi.mocked(shownAiStatus).mockReturnValueOnce(slow.promise);
    const done = vi.fn();
    void ask('xylophone').then(done);
    await vi.advanceTimersByTimeAsync(2499);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledWith(null);
    slow.resolve(ON);
    await vi.advanceTimersByTimeAsync(0);
    expect(ai.interpretPurchase).not.toHaveBeenCalled();
  });

  test('an answer after the cutoff is there when the phrase is typed again', async () => {
    const slow = later<PurchaseAnswer>();
    const { ask, ai } = open(() => slow.promise);
    const first = ask('xylophone');
    await vi.advanceTimersByTimeAsync(2500);
    expect(await first).toBeNull();
    slow.resolve(MOVIES);
    expect(await ask('xylophone')).toMatchObject({ categoryIds: ['movies'] });
    expect(ai.interpretPurchase).toHaveBeenCalledTimes(1);
  });
});
