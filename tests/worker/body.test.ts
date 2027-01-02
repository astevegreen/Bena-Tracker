import { describe, expect, test } from 'vitest';
import { chunksOf, discardRest } from '../../worker/lib/body.ts';

const MB = 1024 * 1024;

/** A body of `chunks` pieces of 1 MB, which says how much of it was taken. */
function body(chunks: number) {
  const taken = { chunks: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (taken.chunks === chunks) return controller.close();
        taken.chunks++;
        controller.enqueue(new Uint8Array(MB));
      },
      cancel() {
        taken.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, taken };
}

describe('the rest of a refused body', () => {
  test('is read to its end after a reader stopped early', async () => {
    const { stream, taken } = body(5);
    for await (const chunk of chunksOf(stream)) if (chunk.byteLength > 0) break;
    await discardRest(stream);
    expect(taken).toEqual({ chunks: 5, cancelled: false });
  });

  test('is read no further than the limit', async () => {
    const { stream, taken } = body(1000);
    await discardRest(stream);
    expect(taken.chunks).toBe(9);
  });

  test('is left alone when someone else reads it, or there is none', async () => {
    const { stream, taken } = body(5);
    stream.getReader();
    await discardRest(stream);
    await discardRest(null);
    expect(taken.chunks).toBe(0);
  });

  test('that stalls, or only trickles, is given up on in time', async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new Uint8Array(3)),
    });
    await expect(discardRest(stalled, 50)).resolves.toBeUndefined();

    const trickling = new ReadableStream<Uint8Array>({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        controller.enqueue(new Uint8Array(1));
      },
    });
    await expect(discardRest(trickling, 50)).resolves.toBeUndefined();
  });

  test('that breaks off is no error', async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.error(new Error('gone')),
    });
    await expect(discardRest(stream)).resolves.toBeUndefined();
  });
});
