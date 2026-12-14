import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check } from 'lucide-react';
import Sheet from '../ui/Sheet';
import Button from '../ui/Button';
import EventFormFields from './EventFormFields';
import RecurrenceExceptions from './RecurrenceExceptions';
import { useAsyncAction } from '../../hooks/useAsyncAction';
import { EMPTY_EVENT_FORM } from '../../lib/constants';
import { saveEventDraft, loadEventDraft, clearEventDraft } from '../../lib/eventDraft';
import type { EventFormData } from '../../types';

/** Wird nach dem Speichern gefeuert, damit offene Listen (Orga-Übersicht) neu laden. */
export const EVENTS_CHANGED_EVENT = 'club-hub:events-changed';

/** Server-Aktion → Formularwerte (Alarme kommen als JSON-Text). */
export function eventToForm(akt: any): EventFormData {
  let alarms: EventFormData['calendar_alarms'] = null;
  if (akt.calendar_alarms) {
    try {
      const parsed = JSON.parse(akt.calendar_alarms);
      alarms = Array.isArray(parsed) ? parsed : null;
    } catch {
      alarms = null;
    }
  }
  return {
    title: akt.title || '',
    date: akt.date || '',
    location: akt.location || '',
    meeting_point: akt.meeting_point || '',
    description: akt.description || '',
    response_deadline: akt.response_deadline || '',
    type: akt.type || 'event',
    route_link: akt.route_link || '',
    recurrence_pattern: akt.recurrence_pattern ?? null,
    recurrence_until: akt.recurrence_until ?? null,
    calendar_alarms: alarms,
  };
}

interface EventFormSheetProps {
  isOpen: boolean;
  /** null = neue Aktion, sonst die Aktion aus /api/admin/events(/:id). */
  event: any | null;
  onClose: () => void;
  onSaved?: () => void;
}

/**
 * „Neue Aktion“ / „Aktion bearbeiten“ – überall dasselbe Formular
 * (Orga-Übersicht, Aktionsseite, Knopf „Neue Aktion“). Entwürfe werden
 * automatisch gesichert und beim nächsten Öffnen wiederhergestellt.
 */
export default function EventFormSheet({ isOpen, event, onClose, onSaved }: EventFormSheetProps) {
  const [formData, setFormData] = useState<EventFormData>(EMPTY_EVENT_FORM);
  const eventId: number | undefined = event?.id;

  // Beim Öffnen: Entwurf (falls vorhanden) vor Server-Daten.
  useEffect(() => {
    if (!isOpen) return;
    const draft = loadEventDraft(eventId);
    if (draft) {
      setFormData(draft);
      toast('Entwurf wiederhergestellt');
    } else {
      setFormData(event ? eventToForm(event) : EMPTY_EVENT_FORM);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, eventId]);

  // Draft-Autosave (debounced) – unterwegs geht beim App-Wechsel nichts verloren.
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => saveEventDraft(formData, eventId), 500);
    return () => clearTimeout(timer);
  }, [formData, isOpen, eventId]);

  const close = useCallback(() => {
    setFormData(EMPTY_EVENT_FORM);
    onClose();
  }, [onClose]);

  const submit = useAsyncAction(
    async () => {
      const url = eventId ? `/api/admin/events/${eventId}` : '/api/admin/events';
      const payload = {
        ...formData,
        recurrence_pattern: formData.recurrence_pattern || null,
        recurrence_until: formData.recurrence_until || null,
      };
      const res = await fetch(url, {
        method: eventId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.status === 401 || res.status === 403) throw new Error('Keine Admin-Berechtigung');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Fehler');
      }
    },
    {
      successMessage: eventId ? 'Aktualisiert' : 'Erstellt',
      onSuccess: () => {
        clearEventDraft(eventId);
        window.dispatchEvent(new CustomEvent(EVENTS_CHANGED_EVENT));
        onSaved?.();
        close();
      },
    },
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit.run();
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={close}
      position="bottom"
      desktopCenter
      lockClose={submit.pending}
      title={eventId ? 'Aktion bearbeiten' : 'Neue Aktion'}
    >
      <form onSubmit={handleSubmit} className="space-y-4 pb-1">
        <EventFormFields value={formData} onChange={setFormData}>
          {eventId && event?.recurrence_pattern && (
            <RecurrenceExceptions eventId={eventId} onChange={() => onSaved?.()} />
          )}
        </EventFormFields>
        <p className="text-xs text-text-dim">Der Entwurf wird automatisch gespeichert.</p>
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <Button variant="secondary" onClick={close} disabled={submit.pending}>
            Abbrechen
          </Button>
          <Button type="submit" icon={Check} loading={submit.pending}>
            {submit.pending ? 'Speichert …' : 'Speichern'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
