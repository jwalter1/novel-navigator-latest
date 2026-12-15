import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

process.env.BROWSERSLIST_IGNORE_OLD_DATA = '1';

export default defineConfig(({command, mode}) => {
  const env = loadEnv(mode, '.', '');
  const isCapacitorBuild = process.env.CAPACITOR_BUILD === 'true';
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        disable: isCapacitorBuild || command === 'serve',
        registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'icon.svg',
          'assets/aistudio/image_1f4aafc9.png',
        ],
        manifest: {
          id: '/',
          name: 'Novel Navigator',
          short_name: 'NovelReader',
          description:
            'An immersive visual novel experience following the exact text of classic novels.',
          theme_color: '#1a1a1a',
          background_color: '#0f0d0b',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['icon.svg', 'pwa-*.png', 'apple-touch-icon.png'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          navigateFallback: null,
          runtimeCaching: [
            {
              urlPattern: ({request, url}) =>
                request.mode === 'navigate' &&
                !url.pathname.startsWith('/api/') &&
                !url.pathname.startsWith('/__/'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'app-shell-html-v1',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                url.pathname.startsWith('/assets/') &&
                (url.pathname.endsWith('.js') ||
                  url.pathname.endsWith('.css') ||
                  url.pathname.endsWith('.woff2')),
              handler: 'CacheFirst',
              options: {
                cacheName: 'app-static-assets-cache-v2',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                (url.pathname.startsWith('/images/') ||
                  url.pathname.startsWith('/assets/') ||
                  url.pathname.startsWith('/audio/')),
              handler: 'CacheFirst',
              options: {
                cacheName: 'local-visual-assets-cache-v4',
                expiration: {
                  maxEntries: 450,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                url.pathname === '/api/s3/get' &&
                (url.searchParams.get('key') || '').startsWith('covers/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 's3-cover-art-cache-v1',
                expiration: {
                  maxEntries: 200,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                url.pathname.startsWith('/api/catalog/'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'catalog-api-data-cache-v2',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                url.pathname.startsWith('/data/novels/'),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'novel-json-data-cache',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                url.pathname.startsWith('/api/novels/') &&
                url.pathname.endsWith('/data-bundle'),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'novel-data-bundle-cache-v1',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: ({url}) =>
                url.origin === self.location.origin &&
                url.pathname === '/api/s3/get' &&
                /\.(?:png|jpe?g|webp|avif)(?:$|\?)/i.test(url.searchParams.get('key') || ''),
              handler: 'CacheFirst',
              options: {
                cacheName: 's3-novel-artwork-cache-v1',
                expiration: {
                  maxEntries: 400,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 4000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/') ||
              id.includes('/node_modules/use-sync-external-store/') ||
              id.includes('/node_modules/reselect/') ||
              id.includes('/node_modules/clsx/') ||
              id.includes('/node_modules/tailwind-merge/') ||
              id.includes('/node_modules/class-variance-authority/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/firebase/') || id.includes('/node_modules/@firebase/')) {
              return 'vendor-firebase';
            }
            if (
              id.includes('/node_modules/recharts/') ||
              id.includes('/node_modules/d3-') ||
              id.includes('/node_modules/victory-vendor/') ||
              id.includes('/node_modules/@reduxjs/') ||
              id.includes('/node_modules/redux/') ||
              id.includes('/node_modules/react-redux/') ||
              id.includes('/node_modules/immer/')
            ) {
              return 'vendor-charts';
            }
            if (id.includes('/node_modules/motion/') || id.includes('/node_modules/framer-motion/')) {
              return 'vendor-motion';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/node_modules/jszip/')) {
              return 'vendor-jszip';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      preTransformRequests: false,
    },
    optimizeDeps: {
      noDiscovery: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'motion/react',
        'clsx',
        'tailwind-merge',
        'class-variance-authority',
        'react-markdown',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        '@base-ui/react/button',
        '@base-ui/react/input',
        '@base-ui/react/merge-props',
        '@base-ui/react/select',
        '@base-ui/react/use-render',
        'recharts',
        'react-redux',
        'use-sync-external-store/shim',
        'use-sync-external-store/shim/with-selector',
        'jszip',
        'zustand',
      ],
    },
  };
});
