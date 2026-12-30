import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
  plugins: [
    react(),
    VitePWA({
      // The person decides when to reload, so an update never interrupts writing.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: 'studyhub',
        name: 'StudyHub',
        short_name: 'StudyHub',
        description: 'Your calendar, tasks, course files and notes in one connected workspace.',
        lang: 'en',
        // start_url and scope follow Vite's base, so a build can live under a subpath.
        display: 'standalone',
        background_color: '#E3E8E6',
        theme_color: '#E3E8E6',
        categories: ['education', 'productivity'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Calendar', url: './#/calendar', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
          { name: 'To-Do', url: './#/todo', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
          { name: 'MyNotes', url: './#/notes', icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Latin subsets are precached. Other scripts are cached the first time they are used.
        globIgnores: ['**/*{cyrillic,greek,vietnamese}*.woff2'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ request, sameOrigin }) => sameOrigin && request.destination === 'font',
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 40 } },
          },
        ],
      },
    }),
  ],
});
