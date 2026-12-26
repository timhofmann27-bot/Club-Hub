/**
 * Globaler fetch-Interceptor — geteilt von beiden Vite-Entries:
 *
 * - main.tsx (App-Shell) und login-entry.tsx (schlanker Login-Bundle) müssen
 *   identisch funktionieren: Auth-Header aus localStorage für Capacitor/APK,
 *   CSRF-Token für gleich-origin state-changing Requests.
 *
 * WICHTIG: Diese Datei darf weder React noch Vite-spezifische Importe
 * enthalten — sie läuft im Browser-Global-Scope beider Bundles.
 */

import { readSessionToken, storeSessionToken } from './sessionToken';
import { adoptTeamFromUrl, readTeam } from './teamSelection';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function getMethod(input: any, init: any): string {
  return (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
}

function getUrl(input: any): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function readCsrfToken(): string | null {
  const match = document.cookie
    .split('; ')
    .find(c => c.startsWith('csrf_token='));
  if (!match) return null;
  try {
    return decodeURIComponent(match.substring('csrf_token='.length));
  } catch {
    return null;
  }
}

function isSameOriginApi(url: string): boolean {
  try {
    const u = new URL(url, window.location.origin);
    return u.origin === window.location.origin && u.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfToken();
  if (existing) return existing;

  // The SPA can be served entirely from the service worker/browser cache. In
  // that case no safe request reaches the server before the first login POST,
  // so the csrf_token cookie is missing and the login is rejected with 403.
  // Force a lightweight same-origin GET with the native fetch to mint it.
  try {
    await fetch('/api/public/check', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    // Let the original request continue; the server will return the real error.
  }
  return readCsrfToken();
}

/** Der Server verlängert Sitzungen von selbst (requireAuth in src/api/session.ts). */
function adoptRenewedSessionToken(response: Response): void {
  const renewed = response.headers.get('X-Session-Token');
  if (renewed) storeSessionToken(renewed);
}

/**
 * Installiert den globalen fetch-Interceptor. Muss genau einmal pro Bundle
 * aufgerufen werden (main.tsx und login-entry.tsx).
 */
export function installFetchInterceptor(): void {
  const originalFetch = window.fetch.bind(window);
  // Push-/Share-Links mit ?team=<id> wählen das Team, bevor der erste Request geht.
  adoptTeamFromUrl();

  window.fetch = async (input, init) => {
    const url = getUrl(input);
    const method = getMethod(input, init);
    const isApi = isSameOriginApi(url);

    if (isApi) {
      // 0) Team-Kopfzeile: welches Team der Nutzer gerade ansieht. Explizit
      //    gesetzte Köpfe (z. B. Offline-Warteschlangen) bleiben unangetastet.
      const team = readTeam();
      if (team) {
        if (input instanceof Request) {
          const newHeaders = new Headers(input.headers);
          if (!newHeaders.has('X-Team')) newHeaders.set('X-Team', team);
          input = new Request(input, { headers: newHeaders });
        } else {
          init = init || {};
          const newHeaders = new Headers(init.headers || {});
          if (!newHeaders.has('X-Team')) newHeaders.set('X-Team', team);
          init.headers = newHeaders;
        }
      }

      // 1) Authorization header from localStorage (for Capacitor APK / Bearer-auth)
      const token = readSessionToken();
      if (token) {
        if (input instanceof Request) {
          const newHeaders = new Headers(input.headers);
          if (!newHeaders.has('Authorization')) {
            newHeaders.set('Authorization', `Bearer ${token}`);
          }
          input = new Request(input, { headers: newHeaders });
        } else {
          init = init || {};
          const newHeaders = new Headers(init.headers || {});
          if (!newHeaders.has('Authorization')) {
            newHeaders.set('Authorization', `Bearer ${token}`);
          }
          init.headers = newHeaders;
        }
      }

      // 2) CSRF token for state-changing requests, only when same-origin and
      //    the user is NOT using Bearer auth (Bearer requests are exempt by
      //    server design). For cookie-based auth, we always send the CSRF
      //    header to pass the server-side check.
      if (!SAFE_METHODS.has(method) && !token) {
        const csrf = await ensureCsrfToken();
        if (csrf) {
          if (input instanceof Request) {
            const newHeaders = new Headers(input.headers);
            if (!newHeaders.has('X-CSRF-Token')) {
              newHeaders.set('X-CSRF-Token', csrf);
            }
            input = new Request(input, { headers: newHeaders });
          } else {
            init = init || {};
            const newHeaders = new Headers(init.headers || {});
            if (!newHeaders.has('X-CSRF-Token')) {
              newHeaders.set('X-CSRF-Token', csrf);
            }
            init.headers = newHeaders;
          }
          // Make sure cookies travel so the server can match csrf_token cookie
          init = { ...init, credentials: init.credentials || 'include' };
        }
      }
    }
    const response = await originalFetch(input, init);
    if (isApi) adoptRenewedSessionToken(response);
    return response;
  };
}
