import { useEffect, useRef } from 'react';
import { flushPendingWrites, OFFLINE_WRITES_SYNCED_EVENT } from './offlineWrites';

/**
 * Globaler Hook (in App.tsx gemountet): sync beim Laden (falls online) und
 * bei jedem online-Event. Sendet zwischengespeicherte Offline-Writes
 * (Kommentare, Umfrage-Stimmen) still nach; erfolgreiche Syncs stoßen über
 * das `jt-offline-writes-synced`-Event ein Refresh offener Seiten an.
 */
export function useOfflineWritesSync(): void {
  useEffect(() => {
    if (navigator.onLine) {
      void flushPendingWrites();
    }
    const onOnline = () => void flushPendingWrites();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
}

/**
 * Führt `refresh` aus, sobald Offline-Writes erfolgreich synchronisiert
 * wurden — damit z. B. nachgereichte Kommentare ohne manuellen Reload
 * sichtbar werden. Gleiches Muster wie usePushRefresh.
 */
export function useOfflineWritesRefresh(refresh: () => void): void {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const handler = () => refreshRef.current();
    window.addEventListener(OFFLINE_WRITES_SYNCED_EVENT, handler);
    return () => window.removeEventListener(OFFLINE_WRITES_SYNCED_EVENT, handler);
  }, []);
}
