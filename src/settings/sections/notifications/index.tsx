import { useEffect, useRef, useState } from 'react';
import { usePreferences, useRepository, useService } from '../../../data/hooks.ts';
import { useSessionValue } from '../../../data/session-context.tsx';
import {
  isSwitchedOn,
  NotReady,
  turnOff,
  turnOn,
  type Owner,
} from '../../../mounts/push_device/device.ts';
import { isAllowed, pushSupport, type PushSupport } from '../../../mounts/push_device/support.ts';
import { ServiceError } from '../../../shared/api/index.ts';
import { Field, Switch, useToast } from '../../../ui/index.ts';
import { defineSettingsSection } from '../../types.ts';

const LABEL = 'Weekly message on this device';
const ABOUT =
  'At most once a week, and only when something is about to reset or expire. A tap on it opens the app. Each phone ' +
  'or computer has its own switch.';

const WHY_NOT: Record<Exclude<PushSupport, 'ready'> | 'demo' | 'not_configured', string> = {
  demo: 'The demo sends no messages. In your own household you can turn this on.',
  'needs-install':
    'On an iPhone or iPad, messages only reach an app on the Home Screen. Tap Share, then Add to Home Screen, open ' +
    'the app from there and turn this on.',
  unsupported: 'This browser can’t receive push messages.',
  blocked:
    'Notifications are blocked for this app. Allow them in the browser’s or the phone’s settings, then come back here.',
  not_configured: 'This app’s server isn’t set up to send messages yet.',
};

function NotificationsSection() {
  const { session } = useSessionValue();
  if (session.kind !== 'demo') return <Device />;
  return (
    <Field label={LABEL} hint={WHY_NOT.demo} inline>
      <Switch checked={false} disabled onChange={() => undefined} />
    </Field>
  );
}

function reasonFor(error: unknown): string {
  if (error instanceof NotReady) {
    return 'The app isn’t ready for messages yet. Reload it and try again.';
  }
  if (error instanceof ServiceError && error.code === 'offline') {
    return 'There’s no connection, so this couldn’t be turned on.';
  }
  return 'That didn’t work. Try again in a moment.';
}

function Device() {
  const { push } = useService();
  const { householdId, memberId, preferences } = useRepository();
  const owner: Owner = { householdId, memberId };
  const digest = usePreferences().value?.push;
  const toast = useToast();
  const [support, setSupport] = useState(pushSupport);
  const [on, setOn] = useState(() => isSwitchedOn(owner));
  const [configured, setConfigured] = useState(true);
  const [turningOn, setTurningOn] = useState(false);
  const busy = useRef(false);

  // Permission can change in the settings of the browser or the phone, while this screen waits behind them.
  const [, setLooked] = useState(0);
  useEffect(() => {
    const look = () => {
      setSupport(pushSupport());
      setLooked((times) => times + 1);
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  useEffect(() => {
    if (support !== 'ready') return;
    let gone = false;
    // Any other failure, such as no connection, says nothing about the server. The tap reports it.
    push.publicKey().catch((error: unknown) => {
      if (!gone && error instanceof ServiceError && error.code === 'not_configured') {
        setConfigured(false);
      }
    });
    return () => {
      gone = true;
    };
  }, [push, support]);

  const checked = turningOn || (on && support === 'ready' && isAllowed());
  const unavailable = support !== 'ready' ? support : configured ? null : 'not_configured';

  const toggle = async (next: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!next) {
        setOn(false);
        await turnOff(push, owner);
        toast.show({ message: 'This device no longer gets the weekly message.' });
        return;
      }
      setTurningOn(true);
      // Nothing is awaited before this: the browser asks for permission only in answer to the tap.
      if (!(await turnOn(push, owner))) {
        toast.show({ message: 'Notifications weren’t allowed, so nothing changed.' });
        return;
      }
      toast.show({ message: 'This device gets the weekly message.' });
      // The household's record says whether this member wants the message at all. Not awaited: offline it may take
      // until much later.
      if (digest && !digest.weeklyDigest) {
        preferences.patch({ push: { weeklyDigest: true } }).catch(() => {
          toast.show({ message: 'That change couldn’t be saved.' });
        });
      }
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'not_configured') setConfigured(false);
      else toast.show({ message: reasonFor(error) });
    } finally {
      busy.current = false;
      setTurningOn(false);
      setOn(isSwitchedOn(owner));
      setSupport(pushSupport());
    }
  };

  return (
    <Field label={LABEL} hint={unavailable ? WHY_NOT[unavailable] : ABOUT} inline>
      <Switch
        checked={checked}
        // Off works without the server's keys. Busy is not disabled, which would take the focus away.
        disabled={unavailable !== null && !checked}
        aria-busy={turningOn}
        onChange={(next) => void toggle(next)}
      />
    </Field>
  );
}

export default defineSettingsSection({
  id: 'notifications',
  order: 10,
  page: 'notifications',
  title: 'Notifications',
  Component: NotificationsSection,
});
