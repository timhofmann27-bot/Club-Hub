/**
 * Kopie des Sitzungs-Tokens im Browser-Speicher, als Ersatz, falls Cookies
 * fehlen. Die Hauptsache bleibt das HttpOnly-Cookie. Kein React, kein Vite:
 * läuft in beiden Bundles (siehe fetchIntercept.ts).
 */
const KEY = 'club_hub_session';
/** Schlüssel aus der Zeit getrennter Konten; werden beim nächsten Token entfernt. */
const LEGACY_KEYS = ['vereinsrunde_admin_token', 'vereinsrunde_person_token'];

/** Liest `exp`, ohne die Signatur zu prüfen – das kann nur der Server. */
function isExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof payload?.exp !== 'number') return false;
    // 30 s Reserve: Das Token soll nicht unterwegs ablaufen.
    return payload.exp * 1000 <= Date.now() + 30_000;
  } catch {
    return true;
  }
}

/** Gültiges Token oder null. Abgelaufene werden entfernt, dann zählt das Cookie. */
export function readSessionToken(): string | null {
  try {
    for (const key of [KEY, ...LEGACY_KEYS]) {
      const token = localStorage.getItem(key);
      if (!token) continue;
      if (!isExpired(token)) return token;
      localStorage.removeItem(key);
    }
  } catch {
    // Privater Modus: ohne Kopie weiter, das Cookie trägt die Sitzung.
  }
  return null;
}

export function clearSessionToken(): void {
  try {
    for (const key of [KEY, ...LEGACY_KEYS]) localStorage.removeItem(key);
  } catch {
    // nichts gespeichert
  }
}

export function storeSessionToken(token: string): void {
  clearSessionToken();
  try {
    localStorage.setItem(KEY, token);
  } catch {
    // Privater Modus: das Cookie trägt die Sitzung.
  }
}
