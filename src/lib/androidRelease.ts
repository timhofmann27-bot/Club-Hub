/**
 * Angaben zum veröffentlichten Android-Build, die die Seite /download zeigt.
 *
 * Die Werte stehen bewusst als Konstanten im Code statt per GitHub-API:
 * Die Seite funktioniert so auch offline und ohne Rate-Limit. Bei jedem
 * neuen Release `version`, `versionCode`, `releasedOn`, `sizeBytes` und
 * `sha256` aus dem gebauten APK nachziehen (`sha256sum`).
 *
 * Tests: tests/androidRelease.test.ts
 */
const RELEASES_BASE = 'https://github.com/timhofmann27-bot/Club-Hub/releases';

/** Übersicht aller Releases (Versionsverlauf, ältere Builds). */
export const ANDROID_RELEASES_URL = RELEASES_BASE;

/**
 * Stabile Download-URL: das Release-Asset heißt immer `Vereinsrunde.apk`,
 * `latest/download/…` zeigt deshalb ohne Versionsnummer auf den neuesten Build.
 * Über VITE_ANDROID_APK_URL übersteuerbar (eigener Mirror, andere Instanz).
 */
export const ANDROID_APK_URL =
  (import.meta.env?.VITE_ANDROID_APK_URL as string | undefined)?.trim()
  || `${RELEASES_BASE}/latest/download/Vereinsrunde.apk`;

export interface AndroidRelease {
  version: string;
  versionCode: number;
  /** ISO-Datum (YYYY-MM-DD) des Builds. */
  releasedOn: string;
  sizeBytes: number;
  sha256: string;
  minAndroid: string;
}

export const ANDROID_RELEASE: AndroidRelease = {
  version: '1.0.0',
  versionCode: 1,
  releasedOn: '2026-12-14',
  sizeBytes: 1148559,
  sha256: '4667a9f7343efdec3b633a88fe3d3fa3288114aed2cdbdf4b2e874df3bf3ad94',
  minAndroid: '9',
};

/** Dateigröße für die Anzeige, deutsch formatiert (1,1 MB / 840 KB). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '–';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** Tag des Builds als deutscher Kurztext (14. Dezember 2026). */
export function formatReleaseDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
