import { collect } from '../registry/collect.ts';
import type { ThemeDefinition } from './tokens.ts';

/** Every file in `src/themes/`. */
export const themes = collect(
  'theme',
  import.meta.glob<ThemeDefinition>('../themes/*.ts', { eager: true, import: 'default' }),
);

const [firstTheme] = themes;
if (!firstTheme) throw new Error('src/themes/ has no theme');

export const defaultTheme: ThemeDefinition = firstTheme;

/** The default for an unknown id, such as a theme that was removed. */
export const themeById = (id: string | undefined | null): ThemeDefinition =>
  themes.find((t) => t.id === id) ?? defaultTheme;
