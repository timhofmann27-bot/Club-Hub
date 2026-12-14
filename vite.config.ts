import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        devOptions: {
          enabled: true,
          // src/sw.ts nutzt ESM-Imports (Workbox-Pakete). Ohne 'module'
          // registriert der Browser den Dev-SW als klassisches Skript und
          // lehnt die Evaluierung ab („ServiceWorker script evaluation
          // failed“) — Push- und notificationclick-Handler wären im Dev-Modus
          // nie aktiv.
          type: 'module',
        },
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        injectManifest: {
          // Der SW precacht nur den App-Shell-Kern (HTML, CSS, Fonts, Icons,
          // Manifest). Die JS-Chunks werden per Runtime-Caching in sw.ts
          // (StaleWhileRevalidate) erst beim ersten Besuch geladen und danach
          // gecacht — das vermeidet einen ~10-MB-Precache beim Erstbesuch
          // (7 MB PNG-Icons + 2,7 MB JS) und hält React.lazy Code-Splitting
          // wirksam.
          globPatterns: [
            '**/*.html',
            '**/*.css',
            '**/*.woff2',
            'manifest.webmanifest',
            'icon-192.png',
            'icon-512.png',
            'icon-maskable-192.png',
            'icon-maskable-512.png',
            'favicon-64.png',
            'apple-touch-icon.png',
          ],
        },
        // The custom SW (src/sw.ts) imports workbox-precaching,
        // workbox-routing, workbox-strategies, workbox-expiration and
        // workbox-cacheable-response and registers both precache and
        // the OSM runtime cache — keeping parity with the previous
        // Workbox-generated SW, plus the new push handler.
        manifest: {
          name: 'Vereinsrunde',
          short_name: 'Vereinsrunde',
          description: 'Termine, Rückmeldungen und Austausch für Vereine und Gruppen',
          theme_color: '#f3f7f2',
          background_color: '#f3f7f2',
          display: 'standalone',
          orientation: 'portrait',
          lang: 'de',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2020',
      cssMinify: true,
      minify: 'esbuild',
      rollupOptions: {
        // MPA: login.html ist ein eigener, schlanker Entry — die Login-Seite
        // lädt weder die App-Shell (AdminLayout + Shell-Komponenten) noch den
        // ganzen App-Code. Die geteilten Vendor-Chunks (react, motion, lucide)
        // werden über den Haupt-Bundle gecacht und fallen nur beim allerersten
        // Besuch an.
        input: {
          main: path.resolve(__dirname, 'index.html'),
          login: path.resolve(__dirname, 'login.html'),
        },
        output: {
          manualChunks: {
            lucide: ['lucide-react'],
            // Stabile Drittanbieter in eigene Chunks legen: Der Browser lädt
            // sie parallel (HTTP/2) und kann sie über Deploys hinweg cachen,
            // weil sich nur der App-Code ändert. motion ist die schwerste
            // einzelne Abhängigkeit — als eigener Chunk blockiert sie den
            // App-Code nicht mehr beim Parsen.
            motion: ['motion/react'],
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          },
        },
      },
      modulePreload: {
        polyfill: true,
        resolveDependencies: (filename, deps) => {
          return deps;
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
