import type { ManifestOptions } from 'vite-plugin-pwa';
import obsidian from '../themes/obsidian.ts';

/**
 * The one colour that every theme shares: a manifest can't follow the theme. Android seems to take its navigation bar
 * from here, and the splash screen has it too. This is the dark theme's tab bar, so there the two meet without an edge,
 * and under a light theme it looks like a plain dark system bar.
 */
const SYSTEM_COLOUR = obsidian.tokens.surface;

/** The web app manifest. vite.config.ts hands it to the PWA plugin, so a change here needs no config change. */
export const manifest: Partial<ManifestOptions> = {
  name: 'Bena-Tracker',
  short_name: 'Bena',
  description: 'Credit card perks, benefits and credits for one household.',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: SYSTEM_COLOUR,
  theme_color: SYSTEM_COLOUR,
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    {
      src: '/icons/icon-maskable-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
  // Long-press on the icon. A path without a route yet opens the first tab.
  shortcuts: [
    { name: 'Which card?', short_name: 'Which card?', url: '/which-card' },
    { name: 'Quick log', short_name: 'Quick log', url: '/quick-log' },
  ],
};
