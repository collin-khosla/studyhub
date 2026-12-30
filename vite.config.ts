import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * Built pages may only run their own scripts and only talk to their own address, so even a bug
 * couldn't send someone's work elsewhere. Written into the page because static hosts vary in what headers they allow.
 */
const contentSecurity = (): Plugin => ({
  name: 'studyhub-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
      const policy = [
        "default-src 'self'", `script-src 'self' ${inline.join(' ')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self'",
        "connect-src 'self'", 'frame-src blob:', "object-src 'none'", "base-uri 'none'", "form-action 'self'",
      ].join('; ');
      return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  },
});

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
  plugins: [
    react(),
    contentSecurity(),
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
        importScripts: ['sw-notify.js'],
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
