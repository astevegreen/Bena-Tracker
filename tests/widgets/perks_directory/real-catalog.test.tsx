// Every card in the real catalog held at once: everything it lists must show.
import '../../ui/helpers.ts';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { catalogFiles } from '../../../src/catalog/data.ts';
import { SessionProvider } from '../../../src/data/session-context.tsx';
import { assembleCatalog } from '../../../src/shared/catalog/files.ts';
import { ToastProvider } from '../../../src/ui/index.ts';
import widget from '../../../src/widgets/perks_directory/index.tsx';
import { freezeToday, testSession } from '../../app/session.tsx';
import { card, household, ROBIN } from './fixture.ts';

const catalog = assembleCatalog(catalogFiles);

beforeEach(() => {
  freezeToday();
});
afterEach(() => {
  vi.useRealTimers();
});

test('every perk, programme and protection can be shown', async () => {
  const templates = Object.values(catalog.cards);
  const data = household();
  data.cards = templates.map((template, at) =>
    card(`card-${at}`, { templateId: template.id, label: `Card ${at}`, cardholderId: ROBIN }),
  );
  const session = testSession(data);
  render(
    <ToastProvider>
      <SessionProvider value={{ session, catalog, signOut: session.signOut }}>
        <widget.Component />
      </SessionProvider>
    </ToastProvider>,
  );
  await screen.findByRole('searchbox', { name: 'Search perks' });
  const page = () => document.body.textContent;

  for (const template of templates) {
    for (const perk of template.perks) expect(page()).toContain(perk.summary);
    for (const { programId } of template.loyalty) {
      expect(page()).toContain(catalog.loyalty[programId]?.name);
    }
  }
  fireEvent.click(screen.getByRole('button', { name: 'Coverage Check' }));
  const picker = screen.getByLabelText('Which card');
  for (const [at, template] of templates.entries()) {
    fireEvent.change(picker, { target: { value: `card-${at}` } });
    for (const protection of template.protections) expect(page()).toContain(protection.terms);
  }
}, 30_000);
