// How a folder becomes a feature. Each kind of module has one registry that finds its files with `import.meta.glob`,
// so adding one never edits a list, and two pull requests that each add one never touch the same file.

export interface RegistryItem {
  /** The folder's name (or the file's, for kinds that are one file). */
  id: string;
  /** Lower comes first. Leave gaps of 10. Ties sort by id. */
  order: number;
}

/** `./my_widget/index.tsx` -> `my_widget`; `./obsidian.ts` -> `obsidian`. */
export function idFromPath(path: string): string {
  const parts = path.replace(/\.[a-z]+$/, '').split('/');
  const last = parts.at(-1) ?? '';
  return last === 'index' ? (parts.at(-2) ?? '') : last;
}

/**
 * Sorts a glob's default exports. A module without a default export, or whose `id` isn't its folder's name, throws:
 * it is a mistake in that module, and a test that loads the registry finds it.
 */
export function collect<T extends RegistryItem>(
  kind: string,
  modules: Readonly<Record<string, T | undefined>>,
): readonly T[] {
  const items = Object.entries(modules).map(([path, item]) => {
    const id = idFromPath(path);
    if (!item) throw new Error(`${kind} ${path} has no default export`);
    if (item.id !== id) throw new Error(`${kind} ${path} has the id "${item.id}", not "${id}"`);
    return item;
  });
  return items.toSorted((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}
