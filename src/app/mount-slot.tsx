import { useOptionalSession } from '../data/session-context.tsx';
import { mounts } from '../mounts/registry.ts';
import type { MountDefinition } from '../mounts/types.ts';
import { Contain } from './contain.tsx';

/** Every mount of one slot that applies now. One that fails disappears; the page goes on. */
export function MountSlot({
  slot,
  tabId,
  available = mounts,
}: {
  slot: MountDefinition['slot'];
  tabId: string | null;
  available?: readonly MountDefinition[];
}) {
  const signedIn = useOptionalSession() !== null;
  return available
    .filter((mount) => mount.slot === slot && (signedIn || mount.scope === 'always'))
    .map(({ id, Component }) => (
      <Contain key={id} name={`Mount ${id}`} loading={null} failed={() => null}>
        <Component tabId={tabId} />
      </Contain>
    ));
}
