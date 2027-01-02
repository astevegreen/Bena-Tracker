// The theme contract. A theme is one file, `src/themes/<id>.ts`, that gives every token a value; components only ever
// use the tokens, as Tailwind colours (`bg-surface`, `text-ink-muted`). `src/styles/app.css` maps them.

export const THEME_TOKENS = [
  /** The page, a card on it, something above a card (sheet, toast), and a well inside one (input, track). */
  'canvas',
  'surface',
  'raised',
  'sunken',
  /** Hairlines, and the edge of a control, which must be seen to be used. */
  'line',
  'line-strong',
  'ink',
  'ink-muted',
  /** A filled control and the text on it; a quiet fill; and accent-coloured text on the page. */
  'accent',
  'on-accent',
  'accent-soft',
  'accent-text',
  /** Text colours, each with the quiet fill it may sit on. */
  'positive',
  'positive-soft',
  'notice',
  'notice-soft',
  'danger',
  'danger-soft',
  'focus',
  /** Behind a sheet: the only token that may be translucent. */
  'scrim',
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];

export interface ThemeDefinition {
  /** The file name. */
  id: string;
  name: string;
  /** Position in the picker. */
  order: number;
  /** Which way the browser draws scrollbars and form controls. */
  colorScheme: 'light' | 'dark';
  /** Six-digit hex, so the contrast test can read it; `scrim` may be any colour. */
  tokens: Record<ThemeToken, string>;
}

export const defineTheme = (theme: ThemeDefinition): ThemeDefinition => theme;

/** Text and the backgrounds it is used on: at least 4.5:1 in every theme. */
export const TEXT_PAIRS: readonly (readonly [ThemeToken, ThemeToken])[] = [
  ...(['ink', 'ink-muted', 'accent-text'] as const).flatMap((text) =>
    (['canvas', 'surface', 'raised', 'sunken'] as const).map((back) => [text, back] as const),
  ),
  ...(['positive', 'notice', 'danger'] as const).flatMap((text) =>
    (['canvas', 'surface', 'raised', `${text}-soft`] as const).map((back) => [text, back] as const),
  ),
  // A form's error inside a well.
  ['danger', 'sunken'],
  ['on-accent', 'accent'],
  ['ink', 'accent-soft'],
  ['accent-text', 'accent-soft'],
  ['ink', 'positive-soft'],
  ['ink', 'notice-soft'],
  ['ink', 'danger-soft'],
];

/** Parts of controls that carry meaning: at least 3:1 in every theme. */
export const GRAPHIC_PAIRS: readonly (readonly [ThemeToken, ThemeToken])[] = [
  // `sunken`: a progress bar's track, a switch's thumb, and controls inside a well.
  ...(['accent', 'line-strong', 'focus'] as const).flatMap((mark) =>
    (['canvas', 'surface', 'raised', 'sunken'] as const).map((back) => [mark, back] as const),
  ),
  // A focused button on the quiet accent fill, as in a banner.
  ['focus', 'accent-soft'],
];
