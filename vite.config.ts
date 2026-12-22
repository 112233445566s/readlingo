import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Served from https://<user>.github.io/readlingo/
export default defineConfig({
  base: '/readlingo/',
  worker: { format: 'es' },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'readlingo — 看書學英文',
        short_name: 'readlingo',
        description: '邊看英文書邊學單字：點字查詢、生字本、間隔複習。',
        lang: 'zh-Hant',
        theme_color: '#b0562f',
        background_color: '#faf7f2',
        display: 'standalone',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The app shell is precached; dictionary shards are cached as they are used.
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        globIgnores: ['dict/**', 'assets/tts.worker-*'],
        runtimeCaching: [
          {
            // The natural voice's code: only fetched by people who switch it on.
            urlPattern: ({ url }) =>
              url.pathname.includes('/assets/tts.worker-') ||
              url.href.startsWith('https://cdn.jsdelivr.net/npm/@huggingface/transformers@'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'natural-voice-code',
              expiration: { maxEntries: 6 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.includes('/dict/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'dict',
              expiration: { maxEntries: 1000 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
})
