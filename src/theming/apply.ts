import { themeById } from './registry.ts';
import { THEME_TOKENS, type ThemeDefinition } from './tokens.ts';

const STORAGE_KEY = 'bena:theme';

/** Puts a theme on an element: the whole page, or one box that previews it. */
export function applyTheme(theme: ThemeDefinition, element: HTMLElement): void {
  for (const token of THEME_TOKENS) element.style.setProperty(`--t-${token}`, theme.tokens[token]);
  element.style.colorScheme = theme.colorScheme;
  element.dataset.theme = theme.id;
}

/** Applies a theme to the page and remembers it on this device, so the next start opens in it at once. */
export function setPageTheme(id: string | undefined): void {
  const theme = themeById(id);
  applyTheme(theme, document.documentElement);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.tokens.canvas);
  try {
    localStorage.setItem(STORAGE_KEY, theme.id);
  } catch {
    // Storage is blocked or full: the theme still applies to this page.
  }
}

/** The theme this device used last, before anyone is signed in. */
export function rememberedThemeId(): string | undefined {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}
