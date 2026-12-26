/**
 * Offline-Foto-Upload-Queue.
 *
 * Fotos sind Blobs — zu groß für localStorage. Deshalb landet die Warteschlange
 * in IndexedDB (`club-hub-photos` / `uploads`). Wird ein Upload bei fehlender
 * Verbindung angestoßen, wird das komprimierte Blob hier zwischengespeichert
 * und beim nächsten Online-Moment still nachgesendet (siehe offlinePhotosSync).
 *
 * Dauerhaft abgelehnte Uploads (400/403/404) werden beim Flush verworfen;
 * Netzwerkfehler/5xx bleiben stehen und werden später erneut versucht.
 */

import { readTeam } from './teamSelection';

const DB_NAME = 'club-hub-photos';
const STORE = 'uploads';

export interface PhotoUpload {
  id?: number;
  eventId: number;
  blob: Blob;
  queuedAt: string;
  /** Team des Uploads (alte Einträge ohne Feld = Team 1). */
  team?: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueuePhotoUpload(eventId: number, blob: Blob, team: string = readTeam() || '1'): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).add({ eventId, blob, queuedAt: new Date().toISOString(), team });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    });
  } catch {
    // IndexedDB nicht verfügbar (Private Mode o. ä.) — Queue ist best-effort.
  }
}

export async function getPendingPhotoUploads(): Promise<PhotoUpload[]> {
  try {
    const db = await openDb();
    const result = await new Promise<PhotoUpload[]>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result as PhotoUpload[]);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    return result;
  } catch {
    return [];
  }
}

export async function countPendingPhotoUploads(): Promise<number> {
  const queue = await getPendingPhotoUploads();
  return queue.length;
}

export async function removePhotoUpload(id: number): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    });
  } catch {}
}

/**
 * Sendet ein Foto mit Offline-Fallback.
 *
 * - offline oder Netzwerkfehler → IndexedDB-Queue, `{ status: 'queued' }`
 * - Server-Erfolg → `{ status: 'ok' }`
 * - Server-Fehler (z. B. kein gültiges Bild) → `{ status: 'error', error }`
 */
export async function uploadPhoto(
  eventId: number,
  blob: Blob
): Promise<{ status: 'ok' } | { status: 'queued' } | { status: 'error'; error: string }> {
  const team = readTeam() || '1';
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueuePhotoUpload(eventId, blob, team);
    return { status: 'queued' };
  }

  try {
    const res = await fetch(`/api/public/events/${eventId}/photos`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/webp', 'X-Team': team },
      body: blob,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { status: 'error', error: err?.error || 'Upload fehlgeschlagen' };
    }
    return { status: 'ok' };
  } catch {
    await enqueuePhotoUpload(eventId, blob, team);
    return { status: 'queued' };
  }
}

/**
 * Sendet alle zwischengespeicherten Fotos nach. Best-effort:
 * - Erfolg → aus der Queue.
 * - 400/403/404 (dauerhaft abgelehnt) → aus der Queue.
 * - Netzwerkfehler/5xx → behalten, später erneut.
 */
export async function flushPendingPhotoUploads(): Promise<number> {
  const queue = await getPendingPhotoUploads();
  if (queue.length === 0) return 0;

  let synced = 0;
  for (const entry of queue) {
    if (entry.id == null) continue;
    try {
      const res = await fetch(`/api/public/events/${entry.eventId}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/webp', 'X-Team': entry.team || '1' },
        body: entry.blob,
      });
      if (res.ok) {
        await removePhotoUpload(entry.id);
        synced += 1;
      } else if (res.status === 400 || res.status === 403 || res.status === 404) {
        // Kein gültiges Bild / keine Berechtigung / Event weg — wird nie
        // erfolgreich, also raus aus der Queue.
        await removePhotoUpload(entry.id);
      }
      // 401/5xx: behalten, später erneut versuchen.
    } catch {
      // Weiterhin offline — beim nächsten online-Event erneut.
    }
  }

  if (synced > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('jt-offline-photos-synced'));
  }
  return synced;
}
