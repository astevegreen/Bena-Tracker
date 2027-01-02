import { collect } from '../registry/collect.ts';
import type { WhichCardSource } from './types.ts';

export const whichCardSources = collect(
  'which-card source',
  import.meta.glob<WhichCardSource>('./sources/*.ts', { eager: true, import: 'default' }),
);
