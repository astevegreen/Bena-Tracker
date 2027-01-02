import { collect } from '../registry/collect.ts';
import type { Interpreter } from './interpreter.ts';

export const interpreters = collect(
  'which-card interpreter',
  import.meta.glob<Interpreter>('./interpreters/*.ts', { eager: true, import: 'default' }),
);
