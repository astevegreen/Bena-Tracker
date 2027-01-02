import { defineSignInMethod } from '../../types.ts';
import { readMarker, readRedirect } from './marker.ts';

// Firebase is large, so it loads after a tap, or for someone who signed in on this device before.
export default defineSignInMethod({
  id: 'google',
  order: 10,
  label: 'Sign in with Google',
  emphasis: 'primary',
  // After the demo, whose link wins.
  resumeOrder: 20,
  resume: async () =>
    readMarker() || readRedirect() ? (await import('./sign-in.ts')).resumeGoogle() : null,
  signIn: async () => (await import('./sign-in.ts')).signInWithGoogle(),
});
