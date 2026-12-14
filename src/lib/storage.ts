/**
 * Safe wrappers around localStorage.
 *
 * localStorage can throw in:
 *  - Private-Browsing-Mode (Safari/Firefox: QuotaExceededError)
 *  - Sandboxed iframes (SecurityError)
 *  - Storage ausgeschaltet / Storage-Limit erreicht
 *
 * Diese Helper fangen ALLE Fehler ab und loggen sie nur, damit die App nicht crasht.
 * Funktionen geben sinnvolle Defaults zurück (null / false) statt zu werfen.
 */

export function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    console.warn('[storage] getItem failed:', key, e);
    return null;
  }
}

export function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    console.warn('[storage] setItem failed:', key, e);
    return false;
  }
}

export function safeRemoveItem(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch (e) {
    console.warn('[storage] removeItem failed:', key, e);
    return false;
  }
}

/**
 * JSON-Parse mit try/catch + localStorage. Gibt Fallback zurück bei jedem Fehler.
 */
export function safeGetJSON<T>(key: string, fallback: T): T {
  const raw = safeGetItem(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    console.warn('[storage] JSON.parse failed:', key, e);
    return fallback;
  }
}

/**
 * JSON-Stringify + localStorage.setItem mit try/catch.
 */
export function safeSetJSON<T>(key: string, value: T): boolean {
  try {
    return safeSetItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('[storage] stringify failed:', key, e);
    return false;
  }
}
