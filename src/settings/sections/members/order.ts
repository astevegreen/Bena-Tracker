import type { Member } from '../../../shared/domain/index.ts';

/** As the page lists and numbers them. */
export const inOrder = (members: readonly Member[]): Member[] =>
  members.toSorted((a, b) => a.order - b.order || a.name.localeCompare(b.name));
