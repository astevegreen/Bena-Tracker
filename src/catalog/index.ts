// The card catalog for the web app.
import { assembleCatalog } from '../shared/catalog/files.ts';
import type { Catalog } from '../shared/domain/index.ts';

let loading: Promise<Catalog> | undefined;

/** Loads the catalog once. A failed load, as when offline before the first visit, is tried again. */
export function loadCatalog(): Promise<Catalog> {
  loading ??= import('./data.ts').then(
    ({ catalogFiles }) => assembleCatalog(catalogFiles),
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}
