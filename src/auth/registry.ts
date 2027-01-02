import { collect } from '../registry/collect.ts';
import { SessionNotice, type Session, type SignInMethod } from './types.ts';

export const signInMethods = collect(
  'sign-in method',
  import.meta.glob<SignInMethod>('./methods/*/index.ts', { eager: true, import: 'default' }),
);

/**
 * The first session that a method can go on with. A method that fails is passed over: its button still works. When none
 * has a session, the first `SessionNotice` is thrown.
 */
export async function resumeSession(
  url: URL,
  methods: readonly SignInMethod[] = signInMethods,
): Promise<Session | null> {
  let notice: SessionNotice | undefined;
  for (const method of methods.toSorted((a, b) => a.resumeOrder - b.resumeOrder)) {
    try {
      const session = await method.resume(url);
      if (session) return session;
    } catch (error) {
      if (error instanceof SessionNotice) notice ??= error;
      else console.error(`Sign-in method ${method.id} could not resume`, error);
    }
  }
  if (notice) throw notice;
  return null;
}
