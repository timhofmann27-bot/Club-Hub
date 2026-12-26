import { safeGetJSON, safeSetJSON, safeRemoveItem } from './storage';
import { isTeamKey, teamKey } from './teamSelection';
import type { EventFormData } from '../types';

// Legacy- und Per-Edit-Schlüssel. Der Legacy-Key bleibt für neue Events,
// damit früher gespeicherte Entwürfe beim Upgrade nicht verloren gehen.
const EVENT_DRAFT_KEY = 'club-hub-event-draft-v1';
const EDIT_DRAFT_PREFIX = 'club-hub-event-draft-edit:';

interface EventDraft {
  form: EventFormData;
  savedAt: string;
}

/** Liefert den localStorage-Schlüssel für den Edit-Scope (je Team getrennt). */
function editKeyFor(eventId: number | string): string {
  return teamKey(`${EDIT_DRAFT_PREFIX}${eventId}`);
}

/**
 * Speichert den Formularstand (debounced vom Aufrufer).
 * Best-effort: schlägt localStorage fehl (Private Mode / voll), wird einfach
 * nicht gesichert — das Erstellen selbst ist davon nicht betroffen.
 *
 * @param form        aktuelle Formular-Werte
 * @param editingId   ID der bearbeiteten Aktion; ohne ID = neuer Entwurf
 */
export function saveEventDraft(form: EventFormData, editingId?: number | string | null): void {
  const key = editingId != null ? editKeyFor(editingId) : teamKey(EVENT_DRAFT_KEY);
  safeSetJSON(key, { form, savedAt: new Date().toISOString() });
}

/** Gibt den zuletzt gespeicherten Entwurf zurück oder null. */
export function loadEventDraft(editingId?: number | string | null): EventFormData | null {
  const key = editingId != null ? editKeyFor(editingId) : teamKey(EVENT_DRAFT_KEY);
  const draft = safeGetJSON<EventDraft | null>(key, null);
  return draft && draft.form ? draft.form : null;
}

/** Entwurf löschen (nach erfolgreichem Erstellen/Aktualisieren). */
export function clearEventDraft(editingId?: number | string | null): void {
  const key = editingId != null ? editKeyFor(editingId) : teamKey(EVENT_DRAFT_KEY);
  safeRemoveItem(key);
}

/** Löscht alle Event-Entwürfe (z. B. beim Logout). */
export function clearAllEventDrafts(): void {
  if (typeof localStorage === 'undefined') return;
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (isTeamKey(k, EVENT_DRAFT_KEY) || k.startsWith(`${EDIT_DRAFT_PREFIX}`))) toRemove.push(k);
  }
  toRemove.forEach((k) => safeRemoveItem(k));
}
