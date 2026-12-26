/**
 * Offline-Checkin-Queue (H2).
 *
 * Schlägt der Check-in wegen fehlender Verbindung fehl, wird er hier
 * zwischengespeichert und später synchronisiert (siehe offlineCheckinSync).
 * Duplikate werden über den HMAC-Token + eventId verhindert.
 */

import { readTeam } from './teamSelection';

const QUEUE_KEY = 'club-hub-checkin-queue-v1';

export interface PendingCheckin {
  eventId: number;
  token: string;
  queuedAt: string;
  eventTitle?: string;
  /** Team des Check-ins (alte Einträge = Team 1). */
  team?: string;
}

const teamOf = (entry: { team?: string }): string => entry.team || '1';

export function getPendingCheckins(): PendingCheckin[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Reiht einen Check-in ein — Duplikate (Token + eventId + Team) werden ignoriert. */
export function enqueueCheckin(entry: PendingCheckin): void {
  try {
    const withTeam: PendingCheckin = { ...entry, team: entry.team || readTeam() || '1' };
    const queue = getPendingCheckins();
    if (queue.some((q) => q.eventId === withTeam.eventId && q.token === withTeam.token && teamOf(q) === teamOf(withTeam))) return;
    queue.push(withTeam);
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Speicher voll oder nicht verfügbar — Queue ist best-effort.
  }
}

export function removeCheckin(eventId: number, token: string, team?: string): void {
  try {
    const queue = getPendingCheckins().filter(
      (q) => !(q.eventId === eventId && q.token === token && (team === undefined || teamOf(q) === teamOf({ team })))
    );
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

export type CheckinResult =
  | { ok: true; eventTitle: string }
  | { ok: false; queued: true }
  | { ok: false; error: string };

/**
 * Sendet einen Check-in mit Offline-Fallback.
 *
 * Eingereiht wird NUR bei echten Verbindungsproblemen (offline oder fetch
 * wirft). Hat der Server geantwortet – auch mit 5xx oder einer HTML-
 * Fehlerseite –, ist ein späteres stilles Nachsenden sinnlos: dann gibt es
 * `{ ok: false, error }` und die Seite zeigt den Fehler an.
 */
export async function submitCheckin(eventId: number, token: string): Promise<CheckinResult> {
  const team = readTeam() || '1';
  const enqueue = (): CheckinResult => {
    enqueueCheckin({ eventId, token, queuedAt: new Date().toISOString(), team });
    return { ok: false, queued: true };
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return enqueue();

  let res: Response;
  try {
    res = await fetch(`/api/public/events/${eventId}/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team': team },
      body: JSON.stringify({ token }),
    });
  } catch {
    return enqueue();
  }

  const data = (await res.json().catch(() => ({}))) as { error?: unknown; eventTitle?: unknown };
  if (!res.ok) {
    if (typeof data.error === 'string' && data.error) return { ok: false, error: data.error };
    if (res.status >= 500) {
      return { ok: false, error: 'Der Server ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal.' };
    }
    return { ok: false, error: 'Check-in fehlgeschlagen.' };
  }
  return { ok: true, eventTitle: typeof data.eventTitle === 'string' && data.eventTitle ? data.eventTitle : 'Aktion' };
}
