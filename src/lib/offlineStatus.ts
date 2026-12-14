import { useEffect, useState } from 'react';
import { getPendingWrites, OFFLINE_WRITES_SYNCED_EVENT } from './offlineWrites';
import { getPendingRsvps } from './offlineRsvp';
import { getPendingCheckins } from './offlineCheckin';
import { countPendingPhotoUploads } from './offlinePhotos';

/**
 * Summiert alle noch nicht synchronisierten Offline-Aktionen
 * (Kommentare/Stimmen, Rückmeldungen, Check-ins).
 */
export function countPendingOfflineActions(): number {
  return (
    getPendingWrites().length +
    getPendingRsvps().length +
    getPendingCheckins().length
  );
}

/**
 * Reaktiver Zähler für ausstehende Offline-Aktionen.
 *
 * Recomputed beim Mount, beim online-Event, nach einem erfolgreichen
 * Write-Sync und als Fallback in einem leichten Intervall (die Queue kann
 * sich in jeder Komponente ändern — die Reads sind nur localStorage).
 */
export function usePendingOfflineCount(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const recompute = async () => {
      // Fotos liegen in IndexedDB (async), der Rest in localStorage (sync).
      const photos = await countPendingPhotoUploads();
      if (!cancelled) setCount(countPendingOfflineActions() + photos);
    };
    void recompute();
    window.addEventListener('online', recompute);
    window.addEventListener(OFFLINE_WRITES_SYNCED_EVENT, recompute);
    const interval = setInterval(recompute, 3000);
    return () => {
      cancelled = true;
      window.removeEventListener('online', recompute);
      window.removeEventListener(OFFLINE_WRITES_SYNCED_EVENT, recompute);
      clearInterval(interval);
    };
  }, []);

  return count;
}
