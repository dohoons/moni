import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import tailwindcss from '@tailwindcss/vite'

const rawBase = process.env.VITE_BASE_PATH || '/'
const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`

// https://vite.dev/config/
export default defineConfig({
  base: normalizedBase,
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
      '/openapi.json': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Moni - 가계부 앱',
        short_name: 'Moni',
        description: '빠르고 간편한 가계부 앱',
        theme_color: '#F2F4F6',
        background_color: '#F2F4F6',
        display: 'standalone',
        start_url: normalizedBase,
        scope: normalizedBase,
        icons: [
          {
            src: `${normalizedBase}icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: `${normalizedBase}icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // Ensure OAuth redirects, API calls, and file exports bypass SW navigation fallback
        navigateFallbackDenylist: [/^\/api\//, /^\/openapi\.json$/],
      },
    }),
  ],
})
