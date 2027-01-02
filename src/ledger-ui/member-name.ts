import { useMembers } from '../data/hooks.ts';
import type { MemberId } from '../shared/domain/index.ts';

/** Looks up a member's first name. `undefined` while the members load, and for someone who has left. */
export function useMemberName(): (id: MemberId | undefined) => string | undefined {
  const members = useMembers().value;
  return (id) => members?.find((member) => member.id === id)?.name;
}
