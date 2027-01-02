import { useMembers } from '../../../data/hooks.ts';
import { useSessionValue } from '../../../data/session-context.tsx';
import { Button } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';

function SessionSection() {
  const { session, signOut } = useSessionValue();
  const me = useMembers().value?.find((member) => member.id === session.repository.memberId);
  const demo = session.kind === 'demo';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p>
        {me ? `You are ${me.name}` : 'You are signed in'}
        {demo ? ', a made-up person in the demo.' : '.'}
      </p>
      <Button onClick={() => void signOut()}>{demo ? 'Leave the demo' : 'Sign out'}</Button>
    </div>
  );
}

export default defineSettingsSection({
  id: 'session',
  order: 90,
  page: 'household',
  title: 'This session',
  Component: SessionSection,
});
