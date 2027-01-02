import { fireEvent, render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { Contain } from '../../src/app/contain.tsx';
import { MountSlot } from '../../src/app/mount-slot.tsx';
import { SessionProvider } from '../../src/data/session-context.tsx';
import type { MountDefinition } from '../../src/mounts/types.ts';
import { testCatalog, testSession } from './session.tsx';

afterEach(() => vi.restoreAllMocks());

const Broken = (): never => {
  throw new Error('broken');
};
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

test('a module that fails keeps its trouble to itself, and can be tried again', () => {
  quiet();
  let works = false;
  const Flaky = () => (works ? <p>Works</p> : <Broken />);
  render(
    <>
      <Contain
        name="Widget a"
        loading={null}
        failed={(retry) => <button onClick={retry}>Again</button>}
      >
        <Flaky />
      </Contain>
      <p>The rest</p>
    </>,
  );
  expect(screen.getByText('The rest')).toBeDefined();
  works = true;
  fireEvent.click(screen.getByRole('button', { name: 'Again' }));
  expect(screen.getByText('Works')).toBeDefined();
});

test('a module that failed is tried again when its page changes', () => {
  quiet();
  const at = (page: string) => (
    <Contain name="Route a" resetKey={page} loading={null} failed={() => <p>Failed</p>}>
      {page === 'bad' ? <Broken /> : <p>Works</p>}
    </Contain>
  );
  const { rerender } = render(at('bad'));
  expect(screen.getByText('Failed')).toBeDefined();
  rerender(at('good'));
  expect(screen.getByText('Works')).toBeDefined();
});

test('a module that loads later shows its placeholder first', async () => {
  const Late = lazy(() => Promise.resolve({ default: () => <p>Here</p> }));
  render(
    <Contain name="Widget a" loading={<p>Loading</p>} failed={() => null}>
      <Late />
    </Contain>,
  );
  expect(screen.getByText('Loading')).toBeDefined();
  expect(await screen.findByText('Here')).toBeDefined();
});

const mount = (id: string, over: Partial<MountDefinition> = {}): MountDefinition => ({
  id,
  order: 10,
  slot: 'overlay',
  scope: 'session',
  Component: ({ tabId }) => <p>{`${id} on ${tabId ?? 'no tab'}`}</p>,
  ...over,
});

test('a mount appears in its slot, and only with a session unless it asks for always', () => {
  quiet();
  const available = [
    mount('signed-in'),
    mount('everywhere', { scope: 'always' }),
    mount('elsewhere', { slot: 'banner', scope: 'always' }),
    mount('broken', { scope: 'always', Component: Broken }),
  ];
  const slot = <MountSlot slot="overlay" tabId="today" available={available} />;
  const { rerender, container } = render(<SessionProvider value={null}>{slot}</SessionProvider>);
  expect(container.textContent).toBe('everywhere on today');
  const session = testSession();
  const value = { session, catalog: testCatalog, signOut: session.signOut };
  rerender(<SessionProvider value={value}>{slot}</SessionProvider>);
  expect(container.textContent).toBe('signed-in on todayeverywhere on today');
});
