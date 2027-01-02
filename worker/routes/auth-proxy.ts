import type { WorkerRoute } from '../types.ts';
import { notBuilt } from '../lib/respond.ts';

/** Serves the sign-in provider's pages from this app's own address, so sign-in also works from a phone's home screen. */
export const authProxyRoute: WorkerRoute = {
  id: 'auth-proxy',
  paths: ['/__/auth/', '/__/firebase/'],
  handle: () => Promise.reject(notBuilt('Sign-in')),
};
