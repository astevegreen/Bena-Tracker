export function processesOf(name: string): number[];
export function runWithEmulator(
  command: string,
  options?: {
    signal?: AbortSignal;
    onStart?: (name: string) => void;
    env?: NodeJS.ProcessEnv;
  },
): Promise<number>;
