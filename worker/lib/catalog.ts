import type { Catalog } from '../../src/shared/domain/index.ts';
import type { Env } from '../env.ts';

/** The card catalog, from the file the web build puts next to the app. */
export async function loadCatalog(env: Env): Promise<Catalog> {
  const response = await env.ASSETS.fetch('https://assets.local/catalog.json');
  if (!response.ok) throw new Error(`catalog.json: ${response.status}`);
  return await response.json<Catalog>();
}
