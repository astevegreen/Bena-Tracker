import type { Session } from '../../auth/types.ts';
import { loadCatalog } from '../../catalog/index.ts';
import { dateInZone } from '../../shared/periods/dates.ts';
import { createDemoRepository } from './repository.ts';
import { buildDemoSeed, demoCaptures, DEMO_TIMEZONE } from './seed/index.ts';
import { createDemoService } from './service.ts';
import { localStorageStore } from './storage.ts';

/** The made-up household, kept on this device. No network request is made. */
export async function openDemoSession(): Promise<Session> {
  const catalog = await loadCatalog();
  const today = () => dateInZone(new Date(), DEMO_TIMEZONE);
  const repository = createDemoRepository({
    seed: () => buildDemoSeed(today(), catalog),
    store: localStorageStore('bena:demo'),
  });
  return {
    kind: 'demo',
    repository,
    service: createDemoService({
      captures: demoCaptures(today()),
      snapshot: () => repository.exportBackup(),
    }),
    signOut: () => repository.close(),
    reset: () => repository.reset(),
  };
}
