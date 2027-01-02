import { expect, test } from 'vitest';
import { manifest } from '../../src/pwa/manifest.ts';
import obsidian from '../../src/themes/obsidian.ts';

test('the system colour is the tab bar of the dark theme', () => {
  const { surface } = obsidian.tokens;
  expect(manifest).toMatchObject({ theme_color: surface, background_color: surface });
});
