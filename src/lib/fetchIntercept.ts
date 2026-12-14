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

/**
 * Returns the localStorage bearer token only while it is still valid.
 *
 * An expired token must not be sent: the server treats any Bearer request as
 * the authoritative session and as CSRF-exempt, so a stale token both evicted
 * the still-valid session cookie and suppressed the CSRF header below. The
 * visible symptoms were a daily forced re-login and a Passkey enrollment that
 * always failed. Expired entries are dropped so the cookie session takes over.
 */
function readUsableBearerToken(): string | null {
  for (const key of ['vereinsrunde_admin_token', 'vereinsrunde_person_token']) {
    const token = localStorage.getItem(key);
    if (!token) continue;
    if (isTokenExpired(token)) {
      localStorage.removeItem(key);
      continue;
    }
    return token;
  }
  return null;
}

/** Reads `exp` from a JWT payload without verifying it — clients cannot verify. */
function isTokenExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof payload?.exp !== 'number') return false;
    // 30s skew so a token about to expire mid-flight is not sent either.
    return payload.exp * 1000 <= Date.now() + 30_000;
  } catch {
    // Unparseable token is unusable as a session.
    return true;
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

/**
 * Picks up a sliding-session token renewed by the server (see
 * renewAdminSessionIfStale in src/api/helpers.ts). The cookie updates itself,
 * but the localStorage bearer copy would otherwise go stale and stop being
 * sent once it expires.
 */
function adoptRenewedSessionToken(response: Response): void {
  const renewed = response.headers.get('X-Session-Token');
  if (!renewed) return;
  try {
    localStorage.setItem('vereinsrunde_admin_token', renewed);
  } catch {
    // Private mode / storage disabled — the cookie still carries the session.
  }
}

/**
 * Installiert den globalen fetch-Interceptor. Muss genau einmal pro Bundle
 * aufgerufen werden (main.tsx und login-entry.tsx).
 */
export function installFetchInterceptor(): void {
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const url = getUrl(input);
    const method = getMethod(input, init);
    const isApi = isSameOriginApi(url);

    if (isApi) {
      // 1) Authorization header from localStorage (for Capacitor APK / Bearer-auth)
      const token = readUsableBearerToken();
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
