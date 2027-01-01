import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { assembleCatalog, CATALOG_KINDS } from '../../src/shared/catalog/files.ts';
import type { Catalog } from '../../src/shared/domain/index.ts';

/** Every JSON file of the catalog folder, by path from its parent (`catalog/cards/…`), and the catalog they make. */
export function readCatalog(dir: string): { files: Record<string, unknown>; catalog: Catalog } {
  const files: Record<string, unknown> = {};
  for (const kind of CATALOG_KINDS) {
    const entries = readdirSync(path.join(dir, kind), { recursive: true, encoding: 'utf8' });
    for (const entry of entries.toSorted()) {
      if (!entry.endsWith('.json')) continue;
      const name = `catalog/${kind}/${entry.replaceAll('\\', '/')}`;
      try {
        files[name] = JSON.parse(readFileSync(path.join(dir, kind, entry), 'utf8'));
      } catch (error) {
        throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
    }
  }
  return { files, catalog: assembleCatalog(files) };
}
