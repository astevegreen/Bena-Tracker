export function processesOf(name: string): number[];
export function claimPorts(): Promise<{ ports: number[]; release: () => Promise<unknown> }>;
export function runWithEmulator(
  command: string,
  options?: {
    signal?: AbortSignal;
    onStart?: (name: string) => void;
    env?: NodeJS.ProcessEnv;
  },
): Promise<number>;
