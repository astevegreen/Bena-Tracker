import { defineSignInMethod } from '../../types.ts';

/** Set while the demo is open, so a reload stays in it. */
const FLAG = 'bena:demo-open';

/** Without storage the demo still opens; only a reload then leaves it. */
function onDevice<T>(access: (storage: Storage) => T): T | undefined {
  try {
    return access(localStorage);
  } catch {
    return undefined;
  }
}

async function open() {
  const { openDemoSession } = await import('../../../data/demo/session.ts');
  const session = await openDemoSession();
  onDevice((storage) => storage.setItem(FLAG, '1'));
  return {
    ...session,
    signOut: async () => {
      onDevice((storage) => storage.removeItem(FLAG));
      await session.signOut();
    },
  };
}

export default defineSignInMethod({
  id: 'demo',
  order: 20,
  label: 'Try the demo',
  emphasis: 'secondary',
  // First: a link with ?demo=1 opens the demo even for someone who is signed in.
  resumeOrder: 10,
  resume: async (url) =>
    url.searchParams.get('demo') === '1' || onDevice((storage) => storage.getItem(FLAG))
      ? open()
      : null,
  signIn: open,
});
