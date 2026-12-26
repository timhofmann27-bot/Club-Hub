import { selectableEventTypes } from '../../lib/eventTypes';
import { useEventTypes } from '../../lib/eventTypeStore';
import { Input, Select, Textarea } from '../ui/Field';
import type { EventFormData } from '../../types';

/**
 * Formularfelder für „Neue Aktion“ / „Aktion bearbeiten“ (Broadcast 2.0).
 * Reine Felder ohne <form> und Buttons – die umgebende Sheet entscheidet
 * über Speichern/Abbrechen. Alle Felder text-base (iOS-Zoom), mit Label.
 */
export default function EventFormFields({
  value,
  onChange,
  idPrefix = 'event-form',
  children,
}: {
  value: EventFormData;
  onChange: (updater: (f: EventFormData) => EventFormData) => void;
  idPrefix?: string;
  /** Zusätzlicher Inhalt nach den Serien-Feldern (z. B. Ausnahmen) */
  children?: React.ReactNode;
}) {
  const { types: eventTypes } = useEventTypes();
  const id = (n: string) => `${idPrefix}-${n}`;
  return (
    <div className="space-y-4">
      <Input
        id={id('title')}
        label="Titel"
        required
        value={value.title}
        onChange={(e) => onChange((f) => ({ ...f, title: e.target.value }))}
        placeholder="z. B. Sommerlager – Aufbau"
      />
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
        <Input
          id={id('date')}
          label="Datum & Uhrzeit"
          type="datetime-local"
          required
          value={value.date}
          onChange={(e) => onChange((f) => ({ ...f, date: e.target.value }))}
          className="[color-scheme:dark]"
        />
        <Select
          id={id('type')}
          label="Typ"
          value={value.type}
          onChange={(e) => onChange((f) => ({ ...f, type: e.target.value as EventFormData['type'] }))}
        >
          {selectableEventTypes(eventTypes, value.type).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </Select>
      </div>
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
        <Input
          id={id('location')}
          label="Ort"
          value={value.location}
          onChange={(e) => onChange((f) => ({ ...f, location: e.target.value }))}
          placeholder="z. B. Vereinsheim"
        />
        <Input
          id={id('meeting')}
          label="Treffpunkt (optional)"
          value={value.meeting_point}
          onChange={(e) => onChange((f) => ({ ...f, meeting_point: e.target.value }))}
          placeholder="z. B. Haupttor"
        />
      </div>
      <Input
        id={id('deadline')}
        label="Rückmeldefrist (optional)"
        type="datetime-local"
        value={value.response_deadline}
        onChange={(e) => onChange((f) => ({ ...f, response_deadline: e.target.value }))}
        className="[color-scheme:dark]"
      />
      <Select
        id={id('alarms')}
        label="Kalender-Erinnerungen"
        hint="Gilt für das Kalender-Abo (iCal-Sync) der Teilnehmer."
        value={value.calendar_alarms ? JSON.stringify(value.calendar_alarms) : 'default'}
        onChange={(e) => {
          const v = e.target.value;
          onChange((f) => ({
            ...f,
            calendar_alarms: v === 'default' ? null : v === 'none' ? [] : (JSON.parse(v) as string[]),
          }));
        }}
      >
        <option value="default">Standard (1 Tag + 2 Std. vorher)</option>
        <option value='["-PT24H"]'>1 Tag vorher</option>
        <option value='["-PT2H"]'>2 Stunden vorher</option>
        <option value='["-PT2H","-PT30M"]'>2 Std. + 30 Min. vorher</option>
        <option value='["-PT12H"]'>12 Stunden vorher</option>
        <option value="none">Keine Erinnerungen</option>
      </Select>
      <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
        <Select
          id={id('recurrence')}
          label="Wiederholung"
          value={value.recurrence_pattern ?? ''}
          onChange={(e) => onChange((f) => ({ ...f, recurrence_pattern: e.target.value || null }))}
        >
          <option value="">Einmalig</option>
          <option value="daily">Täglich</option>
          <option value="weekly">Wöchentlich</option>
          <option value="monthly">Monatlich</option>
          <option value="yearly">Jährlich</option>
        </Select>
        <Input
          id={id('until')}
          label="Serie bis (optional)"
          type="date"
          value={value.recurrence_until || ''}
          onChange={(e) => onChange((f) => ({ ...f, recurrence_until: e.target.value }))}
          className="[color-scheme:dark]"
        />
      </div>
      {children}
      <Textarea
        id={id('description')}
        label="Beschreibung"
        rows={3}
        value={value.description}
        onChange={(e) => onChange((f) => ({ ...f, description: e.target.value }))}
        placeholder="Was erwartet die Teilnehmer?"
      />
      <Input
        id={id('route')}
        label="Route-Link (Komoot etc.)"
        type="url"
        inputMode="url"
        value={value.route_link ?? ''}
        onChange={(e) => onChange((f) => ({ ...f, route_link: e.target.value }))}
        placeholder="https://komoot.de/…"
      />
    </div>
  );
}
