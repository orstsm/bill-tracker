import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,webp}'],
        // Logos are kept once a list has shown them. Downloading all of them up
        // front made every install and update several times bigger.
        globIgnores: ['logos/**'],
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/logos\/.*\.(png|webp)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'service-logos-v2',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
            },
          },
        ],
      },
      includeManifestIcons: false,
      manifest: {
        id: '/',
        name: 'Monthly Bill Tracker',
        short_name: 'Bill Tracker',
        description: 'Track your monthly bills efficiently.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#f2f2f7',
        theme_color: '#f2f2f7',
        categories: ['finance', 'productivity'],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
})
