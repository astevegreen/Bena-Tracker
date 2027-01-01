import type { ManifestOptions } from 'vite-plugin-pwa';

/** The web app manifest. vite.config.ts hands it to the PWA plugin, so a change here needs no config change. */
export const manifest: Partial<ManifestOptions> = {
  name: 'Bena-Tracker',
  short_name: 'Bena',
  description: 'Credit card perks, benefits and credits for one household.',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#f6f7f9',
  theme_color: '#f6f7f9',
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
