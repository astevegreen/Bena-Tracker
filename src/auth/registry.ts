import { collect } from '../registry/collect.ts';
import type { Session, SignInMethod } from './types.ts';

export const signInMethods = collect(
  'sign-in method',
  import.meta.glob<SignInMethod>('./methods/*/index.ts', { eager: true, import: 'default' }),
);

/** The first session that a method can go on with. A method that fails is passed over: its button still works. */
export async function resumeSession(
  url: URL,
  methods: readonly SignInMethod[] = signInMethods,
): Promise<Session | null> {
  for (const method of methods.toSorted((a, b) => a.resumeOrder - b.resumeOrder)) {
    try {
      const session = await method.resume(url);
      if (session) return session;
    } catch (error) {
      console.error(`Sign-in method ${method.id} could not resume`, error);
    }
  }
  return null;
}
