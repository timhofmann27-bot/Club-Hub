/**
 * Generische Offline-Write-Queue.
 *
 * Schreibt ein Mitglied unterwegs etwas (Pinnwand-Kommentar, Umfrage-Stimme)
 * und ist gerade offline, wird der Request hier zwischengespeichert und beim
 * nächsten Online-Moment still nachgesendet (siehe offlineWritesSync).
 *
 * Semantik:
 * - Pro `id` zählt nur der letzte Stand (last-wins) — perfekt für Stimmen,
 *   wo eine erneute Antwort die vorherige ersetzt.
 * - Für append-only-Inhalte (Kommentare) einfach eine eindeutige id verwenden
 *   (siehe uniqueWriteId).
 * - Dauerhaft abgelehnte Requests (400/404) werden beim Flush verworfen;
 *   401/403/5xx bleiben in der Queue und werden später erneut versucht.
 */

import { readTeam } from './teamSelection';

const QUEUE_KEY = 'club-hub-offline-writes-v1';

/** window-Event, das nach einem erfolgreichen Sync gefeuert wird. */
export const OFFLINE_WRITES_SYNCED_EVENT = 'jt-offline-writes-synced';

export interface OfflineWrite {
  /** Dedup-Schlüssel — pro id (und Team) gewinnt der zuletzt eingereihte Eintrag. */
  id: string;
  /** Relativer API-Pfad, z. B. '/api/board/posts/3/comment'. */
  url: string;
  body: unknown;
  queuedAt: string;
  /** Team, in dem geschrieben wurde (alte Einträge = Team 1). */
  team?: string;
}

const teamOf = (write: { team?: string }): string => write.team || '1';

export type SubmitResult =
  | { status: 'ok' }
  | { status: 'queued' }
  | { status: 'error'; error: string };

/** Eindeutige id für append-only-Inhalte (Kommentare). */
export function uniqueWriteId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}:${rand}`;
}

export function getPendingWrites(): OfflineWrite[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Reiht einen Write ein — ältere Einträge mit derselben id werden ersetzt. */
export function enqueueWrite(write: OfflineWrite): void {
  try {
    const withTeam: OfflineWrite = { ...write, team: write.team || readTeam() || '1' };
    const queue = getPendingWrites().filter((w) => !(w.id === withTeam.id && teamOf(w) === teamOf(withTeam)));
    queue.push(withTeam);
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Speicher voll oder nicht verfügbar — Queue ist best-effort.
  }
}

export function removeWrite(id: string, team?: string): void {
  try {
    const queue = getPendingWrites().filter((w) => !(w.id === id && (team === undefined || teamOf(w) === teamOf({ team }))));
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

/**
 * Sendet einen Write mit Offline-Fallback.
 *
 * - offline oder Netzwerkfehler → in die Queue legen, `{ status: 'queued' }`
 * - Server-Erfolg → `{ status: 'ok' }`
 * - Server-Fehler (z. B. Validierung) → `{ status: 'error', error }` (nicht queuen)
 */
export async function submitWrite(write: OfflineWrite): Promise<SubmitResult> {
  const team = write.team || readTeam() || '1';
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueWrite({ ...write, team });
    return { status: 'queued' };
  }

  try {
    const res = await fetch(write.url, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Team': team },
      body: JSON.stringify(write.body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { status: 'error', error: err?.error || 'Speichern fehlgeschlagen' };
    }
    return { status: 'ok' };
  } catch {
    enqueueWrite({ ...write, team });
    return { status: 'queued' };
  }
}

/**
 * Sendet alle zwischengespeicherten Writes nach. Best-effort:
 * - Erfolg → aus der Queue.
 * - 400/404 (dauerhaft abgelehnt) → aus der Queue.
 * - 401/403/5xx oder weiterhin offline → behalten, später erneut.
 */
export async function flushPendingWrites(): Promise<number> {
  const queue = getPendingWrites();
  if (queue.length === 0) return 0;

  let synced = 0;
  for (const write of queue) {
    try {
      const res = await fetch(write.url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Team': teamOf(write) },
        body: JSON.stringify(write.body),
      });
      if (res.ok) {
        removeWrite(write.id, teamOf(write));
        synced += 1;
      } else if (res.status === 400 || res.status === 404) {
        removeWrite(write.id, teamOf(write));
      }
      // 401/403/5xx: Eintrag behalten, später erneut versuchen.
    } catch {
      // Weiterhin offline — beim nächsten online-Event erneut.
    }
  }

  // Offene Fenster (z. B. Pinnwand) benachrichtigen, damit sie ihre lokalen
  // Daten nachziehen — der Server ist jetzt der Wahrheitsgeber.
  if (synced > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OFFLINE_WRITES_SYNCED_EVENT));
  }
  return synced;
}
