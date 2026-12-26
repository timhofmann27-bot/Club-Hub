/**
 * Aktuell gewähltes Team im Browser. Ohne React, damit auch der globale
 * fetch-Interceptor und Offline-Warteschlangen dieselbe Quelle nutzen.
 *
 * Team 1 ist das Standard-Team: Seine Speicher-Schlüssel bleiben unverändert
 * (`teamKey` hängt nur bei anderen Teams `@<id>` an), damit vorhandene Caches,
 * Warenkörbe und Entwürfe beim Update erhalten bleiben.
 */
const TEAM_KEY = 'club-hub-current-team';
export const DEFAULT_TEAM_ID = '1';

function readRaw(): string | null {
  try {
    return sessionStorage.getItem(TEAM_KEY) || localStorage.getItem(TEAM_KEY);
  } catch {
    return null;
  }
}

/** Gespeicherte Team-ID oder null (= Server entscheidet, Heimteam). */
export function readTeam(): string | null {
  const value = readRaw();
  return value && value.trim() ? value.trim() : null;
}

export function storeTeam(teamId: string | number | null | undefined): void {
  const value = teamId == null || teamId === '' ? null : String(teamId);
  try {
    if (value) {
      sessionStorage.setItem(TEAM_KEY, value);
      localStorage.setItem(TEAM_KEY, value);
    }
  } catch {
    // Privater Modus — dann gilt eben das Heimteam.
  }
}

export function clearTeam(): void {
  try {
    sessionStorage.removeItem(TEAM_KEY);
    localStorage.removeItem(TEAM_KEY);
  } catch {}
}

/** Schlüssel je Team; Team 1/ohne Auswahl behält den bisherigen Schlüssel. */
export function teamKey(base: string): string {
  const team = readTeam();
  return !team || team === DEFAULT_TEAM_ID ? base : `${base}@${team}`;
}

/** true, wenn ein Pfad/Schlüssel zu irgendeinem Team gehört (auch @-Varianten). */
export function isTeamKey(key: string, base: string): boolean {
  return key === base || key.startsWith(`${base}@`);
}

/** Entfernt alle Schlüssel einer Basis für alle Teams. */
export function removeTeamKeys(base: string): void {
  try {
    const toRemove: string[] = [];
    // Den Basisschlüssel (Team 1) immer direkt entfernen – so funktioniert es
    // auch mit einfachen localStorage-Stubs ohne length/key (Tests).
    toRemove.push(base);
    const count = typeof localStorage.length === 'number' ? localStorage.length : 0;
    for (let i = 0; i < count; i++) {
      const key = localStorage.key?.(i);
      if (key && key !== base && isTeamKey(key, base)) toRemove.push(key);
    }
    toRemove.forEach((key) => localStorage.removeItem(key));
  } catch {}
}

/**
 * `?team=<id>` aus einem Push-Link oder geteilten Link merken und aus der
 * Adresse entfernen. Muss vor dem ersten API-Aufruf laufen.
 */
export function adoptTeamFromUrl(href: string = typeof window !== 'undefined' ? window.location.href : ''): void {
  if (!href) return;
  try {
    const url = new URL(href);
    const team = url.searchParams.get('team');
    if (!team) return;
    storeTeam(team);
    url.searchParams.delete('team');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {}
}

/** Team aus einem Link (z. B. Push-Nachricht) lesen. */
export function teamFromUrl(href: string): string | null {
  try {
    const url = new URL(href, typeof window !== 'undefined' ? window.location.origin : 'http://app');
    return url.searchParams.get('team');
  } catch {
    return null;
  }
}
