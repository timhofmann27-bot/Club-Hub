import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from './components/ThemeProvider';
import { AuthProvider } from './contexts/AuthContext';
import { registerSW } from 'virtual:pwa-register';
import { installFetchInterceptor } from './lib/fetchIntercept.ts';
import './index.css';

// Initialize PWA service worker
registerSW({ immediate: true });

// Intercept global fetch to automatically add Authorization header for
// Capacitor APK support and CSRF token for same-origin state-changing
// requests. (Logik in src/lib/fetchIntercept.ts — geteilt mit dem
// schlanken Login-Bundle, damit beide identisch funktionieren.)
installFetchInterceptor();

/**
 * Sentry is loaded after the first paint instead of before it. With
 * VITE_SENTRY_DSN configured this moves 266 kB (88 kB gzipped) out of the
 * entry chunk — measured: 991 kB static vs. 725 kB plus an idle-loaded chunk.
 * Without a DSN the library is tree-shaken away entirely and this costs
 * nothing either way.
 *
 * The trade-off: errors thrown in the first moments are not captured. The
 * ErrorBoundary below still renders its fallback, so the user-visible
 * behaviour is unchanged either way.
 */
function loadErrorTracking() {
  import('./lib/sentry')
    .then(({ initSentry }) => initSentry())
    .catch(() => { /* Ohne Fehler-Tracking läuft die App normal weiter. */ });
}

if ('requestIdleCallback' in window) {
  requestIdleCallback(loadErrorTracking, { timeout: 4000 });
} else {
  setTimeout(loadErrorTracking, 1500);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ErrorBoundary>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  </StrictMode>
);

