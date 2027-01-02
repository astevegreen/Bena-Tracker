import { collect } from '../registry/collect.ts';
import type { MountDefinition } from './types.ts';

export const mounts = collect(
  'mount',
  import.meta.glob<MountDefinition>('./*/index.tsx', { eager: true, import: 'default' }),
);
