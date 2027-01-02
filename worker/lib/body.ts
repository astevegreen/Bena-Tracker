// A request whose body is refused still has to be read to its end. An answer sent while the body is still arriving
// can be lost: the connection is reset, or whatever stands in front of the Worker answers 500 in its place.

/** Far more than anything sent here, a photo included. Past it the rest stays unread. */
const MAX_DISCARDED_BYTES = 8 * 1024 * 1024;

/** The chunks of a request's body. Stopping early leaves the body open, for `discardRest`. */
export const chunksOf = (body: ReadableStream<Uint8Array> | null) =>
  body?.values({ preventCancel: true }) ?? [];

/** Reads what is left of a body and keeps none of it. */
export async function discardRest(body: ReadableStream<Uint8Array> | null): Promise<void> {
  // Locked means that someone else is reading it, such as a request that was passed on.
  if (!body || body.locked) return;
  let bytes = 0;
  try {
    for await (const chunk of chunksOf(body)) {
      bytes += chunk.byteLength;
      if (bytes > MAX_DISCARDED_BYTES) break;
    }
  } catch {
    // The sender is gone, so nobody waits for an answer.
  }
}
