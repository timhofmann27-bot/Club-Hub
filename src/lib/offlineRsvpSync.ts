import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { flushPendingRsvps } from './offlineRsvp';

/**
 * Globaler Hook (in App.tsx gemountet): sync beim Laden (falls online) und
 * bei jedem online-Event. Sendet zwischengespeicherte Offline-Rückmeldungen
 * still nach; erfolgreiche Syncs stoßen über das `jt-offline-rsvp-synced`-
 * Event ein Refresh offener Dashboards an.
 */
export function useOfflineRsvpSync(): void {
  useEffect(() => {
    if (navigator.onLine) {
      void flushPendingRsvps();
    }
    const onOnline = () => void flushPendingRsvps();
    // Offline gespeicherte Absage abgelehnt (z. B. ohne Grund) — sichtbar machen.
    const onRejected = (e: Event) => {
      const title = (e as CustomEvent<{ eventTitle?: string }>).detail?.eventTitle;
      toast.error(`Absage${title ? ` für „${title}“` : ''} nicht gespeichert – bitte mit Grund erneut absagen.`, { duration: 8000 });
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('jt-offline-rsvp-rejected', onRejected);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('jt-offline-rsvp-rejected', onRejected);
    };
  }, []);
}
