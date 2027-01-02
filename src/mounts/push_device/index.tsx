import { useEffect } from 'react';
import { addSignedOutStep, addSignOutStep, useSessionValue } from '../../data/session-context.tsx';
import { defineMount } from '../types.ts';
import { dropSubscription, endSession, leaveDevice, registerAgain } from './device.ts';
import { openFromMessages } from './open-from-message.ts';

const drop = () => {
  void dropSubscription().catch(() => undefined);
};

// Also a session that ended while the app was closed. The next one registers again where the switch is on.
addSignedOutStep(drop);

/**
 * Keeps this device's place on the weekly message in step with the session: registered again at every start where
 * the person has it switched on, and removed when they sign out. It shows nothing.
 */
function PushDevice() {
  const { session } = useSessionValue();

  useEffect(() => {
    // The demo has no server, and must leave a real subscription on this device alone.
    if (session.kind !== 'household') return;
    const { push } = session.service;
    const { householdId, memberId } = session.repository;
    const owner = { householdId, memberId };

    // Nothing waits for it, and a failure is tried again at the next start.
    registerAgain(push, owner).catch((error: unknown) => {
      console.warn('This device could not be registered for messages', error);
    });
    const removeStep = addSignOutStep(() => leaveDevice(push, owner));
    const stopEnd = session.onEnd?.(() => {
      endSession(push);
      drop();
    });
    const stopOpening = openFromMessages();
    return () => {
      removeStep();
      stopEnd?.();
      stopOpening();
    };
  }, [session]);

  return null;
}

export default defineMount({
  id: 'push_device',
  order: 30,
  slot: 'overlay',
  scope: 'session',
  Component: PushDevice,
});
