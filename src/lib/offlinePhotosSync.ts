import { useEffect } from 'react';
import { flushPendingPhotoUploads } from './offlinePhotos';

/**
 * Globaler Hook (in App.tsx gemountet): sync beim Laden (falls online) und
 * bei jedem online-Event. Sendet zwischengespeicherte Offline-Fotos still
 * nach.
 */
export function useOfflinePhotosSync(): void {
  useEffect(() => {
    if (navigator.onLine) {
      void flushPendingPhotoUploads();
    }
    const onOnline = () => void flushPendingPhotoUploads();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
}
