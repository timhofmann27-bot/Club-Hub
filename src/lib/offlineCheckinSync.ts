import { useEffect } from 'react';
import { getPendingCheckins, removeCheckin } from './offlineCheckin';

/**
 * H2: Versucht alle zwischengespeicherten Offline-Check-ins zu synchronisieren.
 * Best-effort — Fehler (weiter offline, nicht eingeloggt) lassen den Eintrag
 * in der Queue und der nächste Versuch passiert beim nächsten online-Event.
 *
 * Duplikat-Schutz: Der Server ist idempotent (kein doppeltes XP/Coins bei
 * bereits erfolgtem Check-in), und die Queue selbst verhindert doppelte
 * Einträge für denselben Token + eventId.
 */
export async function flushPendingCheckins(): Promise<void> {
  const queue = getPendingCheckins();
  if (queue.length === 0) return;

  for (const entry of queue) {
    const team = entry.team || '1';
    try {
      const res = await fetch(`/api/public/events/${entry.eventId}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Team': team },
        body: JSON.stringify({ token: entry.token }),
      });
      if (res.ok) {
        // Erfolgreich synchronisiert → aus der Queue.
        removeCheckin(entry.eventId, entry.token, team);
      } else if (res.status === 400 || res.status === 404) {
        // Token abgelaufen/ungültig oder Team weg — wird nie erfolgreich werden → raus.
        removeCheckin(entry.eventId, entry.token, team);
      }
      // 401/403: nicht eingeloggt → Eintrag behalten, später erneut versuchen.
    } catch {
      // Weiterhin offline — beim nächsten online-Event erneut.
    }
  }
}

/**
 * Globaler Hook (in App.tsx gemountet): sync beim Laden (falls online) und
 * bei jedem online-Event.
 */
export function useOfflineCheckinSync(): void {
  useEffect(() => {
    if (navigator.onLine) {
      void flushPendingCheckins();
    }
    const onOnline = () => void flushPendingCheckins();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
}
