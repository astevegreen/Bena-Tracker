// Quick capture in the app: a banner on Today while purchases wait, and the sheet that confirms them. It is a mount
// so that Settings can open the same sheet.
import { useEffect, useRef } from 'react';
import { useSessionValue } from '../../data/session-context.tsx';
import { Button } from '../../ui/index.ts';
import { defineMount, type MountProps } from '../types.ts';
import { InboxSheet } from './inbox-sheet.tsx';
import { isOpen, useLogged } from './logged.ts';
import { inboxOf, useInbox } from './store.ts';

/** How old the list may be when someone comes to look. */
const STALE_MS = 30_000;

function CaptureInbox({ tabId }: MountProps) {
  const { session } = useSessionValue();
  const { inbox, ...state } = useInbox();
  const { captures, reads, open } = state;
  const logged = useLogged(inbox, state);
  const today = tabId === 'today';

  useEffect(() => {
    inbox.refreshIfOlder(STALE_MS);
  }, [inbox, today]);

  // Phones send while the app is in the background, and a lost connection comes back.
  useEffect(() => {
    const returned = () => {
      if (document.visibilityState === 'visible') inbox.refreshIfOlder(5_000);
    };
    const online = () => void inboxOf(session).refresh();
    const stored = ({ key }: StorageEvent) => inbox.storageChanged(key);
    document.addEventListener('visibilitychange', returned);
    window.addEventListener('online', online);
    window.addEventListener('storage', stored);
    return () => {
      document.removeEventListener('visibilitychange', returned);
      window.removeEventListener('online', online);
      window.removeEventListener('storage', stored);
    };
  }, [inbox, session]);

  // What is saved leaves the inbox: at once, and after a lost connection at the next reading that works.
  const done = (captures ?? []).flatMap((c) => (logged?.get(c.id) === 'saved' ? [c.id] : []));
  const doneKey = done.join(' ');
  useEffect(() => {
    for (const id of doneKey.split(' ').filter(Boolean)) void inbox.resolve(id, 'confirmed');
  }, [inbox, doneKey, reads]);

  // The sheet gives focus back to what opened it, which may be the banner that is gone with the last purchase.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) {
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open]);

  const waiting = logged === null ? 0 : (captures ?? []).filter((c) => isOpen(logged, c.id)).length;

  return (
    <>
      {today && waiting > 0 ? (
        <aside
          aria-label="Purchases to confirm"
          className="flex items-center gap-3 rounded-2xl border border-line bg-accent-soft py-2 pr-2 pl-4"
        >
          <p role="status" className="min-w-0 flex-1 text-accent-text">
            {waiting === 1 ? '1 purchase to confirm' : `${waiting} purchases to confirm`}
          </p>
          <Button
            size="sm"
            onClick={() => {
              inbox.setOpen(true);
              void inbox.refresh();
            }}
          >
            Review
          </Button>
        </aside>
      ) : null}
      {open ? <InboxSheet logged={logged} onClose={() => inbox.setOpen(false)} /> : null}
    </>
  );
}

export default defineMount({
  id: 'capture_inbox',
  order: 30,
  slot: 'content-top',
  scope: 'session',
  Component: CaptureInbox,
});
