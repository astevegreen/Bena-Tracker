import { useEffect, useRef } from 'react';
import { useToast } from '../../ui/index.ts';
import { defineMount } from '../types.ts';
import { watchForUpdate } from './watch.ts';

/** Keeps the installed app up to date: it says when a new version is ready, and reloads only when asked. */
function AppUpdate() {
  const toast = useToast();
  // One notice a visit: after a dismissal the new version comes in once every tab is closed.
  const told = useRef(false);

  useEffect(() => {
    // Only a build has a service worker.
    if (!import.meta.env.PROD) return;
    return watchForUpdate((reload) => {
      if (told.current) return;
      told.current = true;
      toast.show({
        message: 'Update available',
        action: { label: 'Reload', onAction: reload },
        durationMs: Infinity,
      });
    });
  }, [toast]);

  return null;
}

export default defineMount({
  id: 'app_update',
  order: 20,
  slot: 'overlay',
  scope: 'always',
  Component: AppUpdate,
});
