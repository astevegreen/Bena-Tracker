import path from 'node:path';
import type { Plugin } from 'vite';
import { readCatalog } from './read.ts';

/**
 * Puts the whole catalog into the build as `/catalog.json`. The Worker reads it from its static assets
 * (worker/lib/catalog.ts), since its bundler has no `import.meta.glob`.
 */
export function catalogJson(): Plugin {
  let root = process.cwd();
  return {
    name: 'catalog-json',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle() {
      const { catalog } = readCatalog(path.join(root, 'catalog'));
      this.emitFile({
        type: 'asset',
        fileName: 'catalog.json',
        source: JSON.stringify(catalog),
      });
    },
  };
}
