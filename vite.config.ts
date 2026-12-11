import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Relative Basis: läuft unverändert auf GitHub Pages (Unterpfad) und Netlify (Root).
export default defineConfig({
  base: './',
  // Mediabunny ist groß, wird aber einmal offline zwischengespeichert.
  build: {
    chunkSizeWarningLimit: 1000,
    // Zweite Seite: Dankeseite für den QR-Code im Abspann
    rollupOptions: { input: { main: 'index.html', danke: 'danke/index.html' } },
  },
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Törnclip',
        short_name: 'Törnclip',
        description: 'Aus den Aufnahmen eines Segeltags ein kurzes Video machen.',
        lang: 'de',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b1f33',
        theme_color: '#0b1f33',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,tsv,bin}'],
        globIgnores: ['danke/**'],
        navigateFallbackDenylist: [/\/danke\//],
        // Ortsliste und Kartendaten sollen offline verfügbar sein
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
});
