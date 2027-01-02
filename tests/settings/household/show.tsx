// Draws one settings section over a made-up session.
import '../../ui/helpers.ts';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import type { HouseholdData } from '../../../src/shared/domain/index.ts';
import type { SettingsSection } from '../../../src/settings/types.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import { testCatalog, testSession, type TestSession } from '../../app/session.tsx';
import { fixtureHousehold } from '../../data/fixture.ts';

export async function show(
  section: SettingsSection,
  data: HouseholdData = fixtureHousehold(),
  session: TestSession = testSession(data),
) {
  const view = render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog: testCatalog, signOut: session.signOut }}>
        <section.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  await act(async () => undefined);
  return { ...view, session };
}

export const household = async ({ repository }: TestSession) =>
  (await repository.exportBackup()).data;

export const tap = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

export const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
