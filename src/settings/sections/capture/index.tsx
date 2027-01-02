// Quick capture: where a phone sends purchases to, the tokens it sends with, and the way to the inbox.
import { useSessionValue } from '../../../data/session-context.tsx';
import { inboxOf, useInbox } from '../../../mounts/capture_inbox/store.ts';
import { CAPTURE_PATHS } from '../../../shared/api/index.ts';
import { Button } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';
import { CopyField } from '../../copy-field.tsx';
import { CaptureHelp } from './help.tsx';
import { Tokens, useTokens } from './tokens.tsx';

function CaptureSection() {
  const { session } = useSessionValue();
  const { captures } = useInbox();
  const tokens = useTokens();
  const unset = tokens.error?.code === 'not_configured';
  const waiting = captures?.length ?? 0;

  return (
    <div className="grid gap-4">
      <p>
        Your phone can send a purchase here as you pay. It waits in your inbox, and nothing is
        logged until you confirm it. The question mark above has the steps to set it up.
      </p>
      {session.kind === 'demo' ? (
        <p className="rounded-xl bg-notice-soft p-3 text-sm text-notice">
          This is the demo. Its tokens and purchases are made up, and no phone can send to it: that
          needs your own copy of the app online.
        </p>
      ) : null}
      {unset ? (
        <p className="rounded-xl bg-notice-soft p-3 text-sm text-notice">
          Quick capture isn’t set up on this copy of the app. Whoever runs it can turn it on by
          deploying its server.
        </p>
      ) : (
        <>
          <div>
            <Button
              onClick={() => {
                inboxOf(session).setOpen(true);
                void inboxOf(session).refresh();
              }}
            >
              {waiting > 0 ? `Open the inbox (${waiting})` : 'Open the inbox'}
            </Button>
          </div>
          {session.kind === 'demo' ? null : (
            <CopyField
              label="Address to send to"
              value={new URL(CAPTURE_PATHS.post, location.origin).href}
            />
          )}
          <Tokens tokens={tokens} />
        </>
      )}
    </div>
  );
}

export default defineSettingsSection({
  id: 'capture',
  order: 10,
  page: 'capture',
  title: 'Phone capture',
  Component: CaptureSection,
  Help: CaptureHelp,
});
