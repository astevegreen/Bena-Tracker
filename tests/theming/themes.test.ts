import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { defaultTheme, themeById, themes } from '../../src/theming/registry.ts';
import { GRAPHIC_PAIRS, TEXT_PAIRS, THEME_TOKENS } from '../../src/theming/tokens.ts';

/** WCAG's relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

test('the contrast formula gives the known extremes', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});

test.each(themes.map((theme) => [theme.id, theme] as const))(
  'every pair of colours in %s can be read',
  (_, { tokens }) => {
    for (const token of THEME_TOKENS.filter((t) => t !== 'scrim'))
      expect(tokens[token], token).toMatch(/^#[0-9a-f]{6}$/);
    for (const [minimum, pairs] of [
      [4.5, TEXT_PAIRS],
      [3, GRAPHIC_PAIRS],
    ] as const)
      for (const [front, back] of pairs)
        expect(contrast(tokens[front], tokens[back]), `${front} on ${back}`).toBeGreaterThanOrEqual(
          minimum,
        );
  },
);

test('every token is a Tailwind colour, and no colour is without a token', () => {
  const css = readFileSync('src/styles/app.css', 'utf8');
  const mapped = [...css.matchAll(/--color-([a-z-]+): var\(--t-([a-z-]+)\);/g)];
  for (const [, colour, token] of mapped) expect(colour).toBe(token);
  expect(mapped.map(([, colour]) => colour).toSorted()).toEqual([...THEME_TOKENS].toSorted());
});

test('the three launch themes are there in order, with Ledger Light first', () => {
  expect(themes.map((theme) => theme.id)).toEqual(['ledger-light', 'obsidian', 'spiced-ochre']);
  expect(defaultTheme.id).toBe('ledger-light');
  expect(themes.map((theme) => theme.colorScheme)).toEqual(['light', 'dark', 'light']);
});

test('a theme that is gone falls back to the first one', () => {
  expect(themeById('no-such-theme')).toBe(defaultTheme);
  expect(themeById(undefined)).toBe(themes[0]);
});
