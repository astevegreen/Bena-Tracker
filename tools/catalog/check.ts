// `pnpm test:catalog` checks the catalog; `pnpm catalog:schema` writes the JSON schemas its editors read.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { format } from 'prettier';
import { z } from 'zod';
import { CATALOG_KINDS } from '../../src/shared/catalog/files.ts';
import { readCatalog } from './read.ts';
import { FILE_SCHEMAS } from './schema.ts';
import { validateCatalog } from './validate.ts';

const root = path.join(import.meta.dirname, '../..');
const catalogDir = path.join(root, 'catalog');
const schemaDir = path.join(catalogDir, 'schema');

const schemas = CATALOG_KINDS.map((kind) => {
  const { name, schema } = FILE_SCHEMAS[kind];
  const json: unknown = JSON.parse(
    JSON.stringify(z.toJSONSchema(schema, { target: 'draft-7', io: 'input' })),
  );
  return { file: `${name}.schema.json`, json };
});

function read(file: string): unknown {
  try {
    return JSON.parse(readFileSync(path.join(schemaDir, file), 'utf8'));
  } catch {
    return undefined;
  }
}

function check(): string[] {
  const { files } = readCatalog(catalogDir);
  const stale = schemas
    .filter(({ file, json }) => !isDeepStrictEqual(read(file), json))
    .map(({ file }) => `catalog/schema/${file}: out of date, run \`pnpm catalog:schema\``);
  const problems = [...validateCatalog(files), ...stale];
  if (problems.length === 0) {
    console.log(`Catalog OK: ${Object.keys(files).length} files.`);
  }
  return problems;
}

if (process.argv.includes('--write-schema')) {
  mkdirSync(schemaDir, { recursive: true });
  for (const { file, json } of schemas) {
    const text = await format(JSON.stringify(json), { parser: 'json', printWidth: 100 });
    writeFileSync(path.join(schemaDir, file), text);
  }
  console.log(`Wrote ${schemas.length} JSON schemas.`);
} else {
  let problems: string[];
  try {
    problems = check();
  } catch (error) {
    problems = [error instanceof Error ? error.message : String(error)];
  }
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
