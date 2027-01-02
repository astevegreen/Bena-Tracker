// How the files under `catalog/` become one `Catalog`: one id per file, and the id is the path.
import type {
  Catalog,
  CardTemplate,
  LoyaltyProgram,
  ProtectionRule,
  RewardCurrency,
  SpendCategory,
} from '../domain/index.ts';

/** The folders of `catalog/`, which are also the keys of `Catalog`. */
export const CATALOG_KINDS = [
  'cards',
  'protections',
  'loyalty',
  'currencies',
  'categories',
] as const;

export type CatalogKind = (typeof CATALOG_KINDS)[number];

interface Entries {
  cards: CardTemplate;
  protections: ProtectionRule;
  loyalty: LoyaltyProgram;
  currencies: RewardCurrency;
  categories: SpendCategory;
}

/** `…/catalog/cards/amex/gold.json` -> `{ kind: 'cards', id: 'amex/gold' }`; `null` for any other file. */
export function catalogFileId(path: string): { kind: CatalogKind; id: string } | null {
  const match = /(?:^|\/)catalog\/([a-z]+)\/(.+)\.json$/.exec(path.replaceAll('\\', '/'));
  const kind = CATALOG_KINDS.find((k) => k === match?.[1]);
  const id = match?.[2];
  return kind && id ? { kind, id } : null;
}

/** A file's `$schema` key is for its editor, not part of the catalog. */
function withoutSchema(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const { $schema: _, ...rest } = value as Record<string, unknown>;
  return rest;
}

/** Joins parsed files, keyed by path, into a catalog. Files outside the five folders are left out. */
export function assembleCatalog(files: Readonly<Record<string, unknown>>): Catalog {
  const catalog: { [K in CatalogKind]: Record<string, Entries[K]> } = {
    cards: {},
    protections: {},
    loyalty: {},
    currencies: {},
    categories: {},
  };
  for (const path of Object.keys(files).toSorted()) {
    const file = catalogFileId(path);
    // The files are checked against the schema by `pnpm test:catalog`, not here on every start.
    if (file) (catalog[file.kind] as Record<string, unknown>)[file.id] = withoutSchema(files[path]);
  }
  return catalog;
}
