// Gzip and UTF-8 through the web-standard classes, which the browser, the Worker and Node all have. `src/shared/` is
// checked against the language alone, so what is used of them is declared here.
interface ByteStreams {
  writable: {
    getWriter(): { write(bytes: Uint8Array): Promise<void>; close(): Promise<void> };
  };
  readable: {
    getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array | undefined }> };
  };
}

declare const CompressionStream: new (format: 'gzip') => ByteStreams;
declare const DecompressionStream: new (format: 'gzip') => ByteStreams;
declare const TextEncoder: new () => { encode(text: string): Uint8Array };
declare const TextDecoder: new (
  encoding: 'utf-8',
  options: { fatal: boolean },
) => { decode(bytes: Uint8Array): string };

export const toUtf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Throws on bytes that aren't UTF-8. */
export const fromUtf8 = (bytes: Uint8Array): string =>
  new TextDecoder('utf-8', { fatal: true }).decode(bytes);

export const gzip = (bytes: Uint8Array): Promise<Uint8Array> =>
  through(new CompressionStream('gzip'), bytes);

/** Rejects when the bytes aren't one complete gzip file, or its checksum doesn't match. */
export const gunzip = (bytes: Uint8Array): Promise<Uint8Array> =>
  through(new DecompressionStream('gzip'), bytes);

async function through(
  { writable, readable }: ByteStreams,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const write = async () => {
    const writer = writable.getWriter();
    // Not one after the other: on a bad file both fail, and each failure must be handled.
    await Promise.all([writer.write(bytes), writer.close()]);
  };
  const read = async () => {
    const reader = readable.getReader();
    const chunks: Uint8Array[] = [];
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      if (next.value) chunks.push(next.value);
    }
    return joinBytes(chunks);
  };
  const [result] = await Promise.all([read(), write()]);
  return result;
}

export function joinBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.length;
  }
  return joined;
}
