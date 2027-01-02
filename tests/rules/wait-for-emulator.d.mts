export function waitFor(
  name: string,
  url: string,
  isReady: (text: string) => boolean,
  limit?: number,
): Promise<void>;
