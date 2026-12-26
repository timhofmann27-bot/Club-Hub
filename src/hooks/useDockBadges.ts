import { useState, useEffect, useCallback } from 'react';
import { startOfDay, endOfDay } from 'date-fns';
import { usePushRefresh } from '../lib/pushEvents.ts';
import { expandRecurringDates } from '../lib/recurrence';
import { teamKey } from '../lib/teamSelection.ts';

/**
 * Dock-Badges für das mobile Bottom-Dock:
 *  - Kalender: leuchtet, wenn heute eine Aktion stattfindet (inkl. Serien)
 *  - Pinnwand: zählt Beiträge, die neuer sind als der letzte Pinnwand-Besuch
 *
 * Beide fetchen erst, wenn jemand angemeldet ist (`enabled`), und laden bei
 * Push im offenen, sichtbaren Fenster still nach (usePushRefresh) — kein
 * Polling. Jede Anfrage zählt aufs API-Limit (src/lib/apiRateLimit.ts).
 */

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

const PINNWAND_LAST_SEEN_KEY = 'jt-pinnwand-last-seen';

/** Wird von der Pinnwand-Seite aufgerufen, sobald die Beiträge geladen sind. */
export function markPinnwandSeen(): void {
  try {
    localStorage.setItem(teamKey(PINNWAND_LAST_SEEN_KEY), new Date().toISOString());
  } catch {
    // Private Mode / Speicher voll — Badge-Funktion ist best-effort.
  }
}

export function getPinnwandLastSeen(): number {
  try {
    const raw = localStorage.getItem(teamKey(PINNWAND_LAST_SEEN_KEY));
    if (!raw) return 0;
    const t = new Date(raw).getTime();
    return Number.isFinite(t) ? t : 0;
  } catch {
    return 0;
  }
}

/** Läuft heute mindestens eine Aktion? (Serien-Instanzen werden mitgezählt.) */
export function useTodayEventBadge(enabled = true): boolean {
  const [hasTodayEvent, setHasTodayEvent] = useState(false);

  const load = useCallback(() => {
    if (!enabled || isHidden()) return;
    fetch('/api/calendar/events', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : []))
      .then((events: any[]) => {
        const todayStart = startOfDay(new Date());
        const todayEnd = endOfDay(new Date());
        const hit = (events || []).some((ev) =>
          expandRecurringDates({
            baseDate: ev.date,
            pattern: ev.recurrence_pattern || null,
            until: ev.recurrence_until || null,
            rangeStart: todayStart,
            rangeEnd: todayEnd,
          }).length > 0
        );
        setHasTodayEvent(hit);
      })
      .catch(() => {});
  }, [enabled]);

  useEffect(() => {
    load();
  }, [load]);

  usePushRefresh(load);

  return hasTodayEvent;
}

/**
 * Anzahl Pinnwand-Beiträge seit dem letzten Besuch der Pinnwand.
 * `onPinnwand`: Die Pinnwand lädt die Beiträge selbst und markiert sie als
 * gesehen – dort also kein zweiter Abruf, Badge ist 0.
 */
export function useNewBoardPostsCount(enabled = true, onPinnwand = false): number {
  const [count, setCount] = useState(0);

  const load = useCallback(() => {
    if (onPinnwand) { setCount(0); return; }
    if (!enabled || isHidden()) return;
    fetch('/api/board/posts', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : []))
      .then((posts: any[]) => {
        const lastSeen = getPinnwandLastSeen();
        if (!lastSeen) {
          setCount(0);
          return;
        }
        const fresh = (posts || []).filter((p) => {
          const t = new Date(p.created_at).getTime();
          return Number.isFinite(t) && t > lastSeen;
        }).length;
        setCount(fresh);
      })
      .catch(() => {});
  }, [enabled, onPinnwand]);

  useEffect(() => {
    load();
  }, [load]);

  usePushRefresh(load);

  return count;
}
