import { useEffect, useState } from 'react';
import { safeRemoveItem } from './storage';

/** Google sperrt Anmeldungen in eingebetteten Browsern (Android-App). */
export function isEmbeddedBrowser(userAgent: string): boolean {
  return /(ClubHub|Vereinsrunde)Android\/|; wv\)/.test(userAgent);
}

/** true, sobald der Server Google eingerichtet meldet. Fehler = ausgeblendet. */
export function useGoogleEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (isEmbeddedBrowser(navigator.userAgent)) return;
    let active = true;
    fetch('/api/public/auth/google')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (active) setEnabled(!!d?.enabled); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  return enabled;
}

/** Verlässt die App Richtung Google; zurück geht es über den Server-Callback. */
export function startGoogleLogin(params: { code?: string; weiter?: string | null } = {}): void {
  // Alte Bearer-Kopien würden sonst die neue Cookie-Sitzung überstimmen.
  safeRemoveItem('vereinsrunde_admin_token');
  safeRemoveItem('vereinsrunde_person_token');
  const query = new URLSearchParams();
  if (params.code) query.set('code', params.code);
  if (params.weiter) query.set('weiter', params.weiter);
  const suffix = query.toString();
  window.location.href = `/api/public/auth/google/start${suffix ? `?${suffix}` : ''}`;
}

/** Texte zu `?google=…` nach dem Rücksprung. */
export const GOOGLE_RESULT_TEXT: Record<string, string> = {
  abgebrochen: 'Google-Anmeldung abgebrochen.',
  fehler: 'Die Google-Anmeldung hat nicht geklappt. Bitte noch einmal versuchen.',
  aus: 'Die Google-Anmeldung ist hier nicht eingerichtet.',
  vergeben: 'Dieses Google-Konto ist schon mit einem anderen Mitglied verknüpft.',
};
