/**
 * Offline-RSVP-Queue.
 *
 * Schlägt eine Rückmeldung wegen fehlender Verbindung fehl (z. B. unterwegs
 * auf einer Wanderung), wird sie hier zwischengespeichert und beim nächsten
 * Online-Moment still nachgesendet (siehe offlineRsvpSync).
 *
 * Pro Token gilt nur der letzte Wunsch: Antwortet jemand offline erst „Ja"
 * und später „Nein", überschreibt der neue Eintrag den alten in der Queue —
 * synchronisiert wird immer der aktuelle Stand.
 */

import { readTeam } from './teamSelection';

const QUEUE_KEY = 'club-hub-rsvp-queue-v1';

export interface PendingRsvp {
  token: string;
  status: 'yes' | 'no' | 'maybe' | 'pending';
  comment?: string | null;
  guests_count?: number;
  queuedAt: string;
  eventTitle?: string;
  /** Team, in dem die Rückmeldung abgegeben wurde (alte Einträge = Team 1). */
  team?: string;
}

const teamOf = (entry: { team?: string }): string => entry.team || '1';

export function getPendingRsvps(): PendingRsvp[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Reiht eine Rückmeldung ein — ältere Einträge für denselben Token werden ersetzt. */
export function enqueueRsvp(entry: PendingRsvp): void {
  try {
    const withTeam: PendingRsvp = { ...entry, team: entry.team || readTeam() || '1' };
    const queue = getPendingRsvps().filter((q) => !(q.token === withTeam.token && teamOf(q) === teamOf(withTeam)));
    queue.push(withTeam);
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Speicher voll oder nicht verfügbar — Queue ist best-effort.
  }
}

export function removeRsvp(token: string, team?: string): void {
  try {
    const queue = getPendingRsvps().filter((q) => !(q.token === token && (team === undefined || teamOf(q) === teamOf({ team }))));
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

/**
 * Sendet eine Rückmeldung mit Offline-Fallback.
 *
 * - offline oder Netzwerkfehler → in die Queue legen, `{ queued: true }`
 * - Server-Erfolg → `{ ok: true }`
 * - Server-Fehler (z. B. Frist abgelaufen) → `{ ok: false, error }` (nicht queuen)
 */
export async function respondRsvp(
  token: string,
  payload: { status: string; comment?: string | null; guests_count?: number },
  opts?: { eventTitle?: string }
): Promise<{ ok: true } | { ok: false; queued: true } | { ok: false; error: string }> {
  const team = readTeam() || '1';
  const queue = (result: 'ok' | 'queued' | 'error', error?: string) => {
    if (result === 'queued') {
      enqueueRsvp({
        token,
        status: payload.status as PendingRsvp['status'],
        comment: payload.comment ?? null,
        guests_count: payload.guests_count ?? 0,
        queuedAt: new Date().toISOString(),
        eventTitle: opts?.eventTitle,
        team,
      });
      return { ok: false as const, queued: true as const };
    }
    if (result === 'ok') return { ok: true as const };
    return { ok: false as const, error: error || 'Speichern fehlgeschlagen' };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return queue('queued');
  }

  try {
    const res = await fetch(`/api/public/invite/${token}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Team': team },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return queue('error', err?.error || 'Speichern fehlgeschlagen');
    }
    return queue('ok');
  } catch {
    return queue('queued');
  }
}

/**
 * Sendet alle zwischengespeicherten Rückmeldungen nach. Best-effort:
 * Fehler (weiter offline) lassen den Eintrag in der Queue, der nächste
 * Versuch passiert beim nächsten online-Event.
 *
 * Erfolgreich synchronisierte Einträge werden entfernt; Einträge, die der
 * Server dauerhaft ablehnt (404 unbekannter Token, 400 Frist abgelaufen),
 * ebenfalls — die werden nie erfolgreich.
 */
export async function flushPendingRsvps(): Promise<number> {
  const queue = getPendingRsvps();
  if (queue.length === 0) return 0;

  let synced = 0;
  for (const entry of queue) {
    try {
      const res = await fetch(`/api/public/invite/${entry.token}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Team': teamOf(entry) },
        body: JSON.stringify({
          status: entry.status,
          comment: entry.comment ?? null,
          guests_count: entry.guests_count ?? 0,
        }),
      });
      if (res.ok) {
        removeRsvp(entry.token, teamOf(entry));
        synced += 1;
      } else if (res.status === 400 || res.status === 404) {
        // Frist abgelaufen / Token ungültig / Absage ohne Grund — wird nie
        // erfolgreich → raus. Abgelehnte Absagen nicht still verschlucken.
        removeRsvp(entry.token, teamOf(entry));
        if (entry.status === 'no' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('jt-offline-rsvp-rejected', {
            detail: { token: entry.token, eventTitle: entry.eventTitle },
          }));
        }
      }
      // 401/403 oder andere Fehler: Eintrag behalten, später erneut versuchen.
    } catch {
      // Weiterhin offline — beim nächsten online-Event erneut.
    }
  }

  // Offene Fenster (z. B. PersonDashboard) benachrichtigen, damit sie ihre
  // lokalen Status nachziehen — der Server ist jetzt der Wahrheitsgeber.
  if (synced > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('jt-offline-rsvp-synced'));
  }
  return synced;
}
