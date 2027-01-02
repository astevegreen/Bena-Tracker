// Every catalog file, bundled. Only `index.ts` imports this, on demand, so the data is one lazy chunk.
export const catalogFiles: Record<string, unknown> = import.meta.glob(
  '../../catalog/{cards,protections,loyalty,currencies,categories}/**/*.json',
  { eager: true, import: 'default' },
);
