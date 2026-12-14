import React, { useEffect, useState } from 'react';
import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import Sticker from '../ui/Sticker';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { Input } from '../ui/Field';
import toast from 'react-hot-toast';
import { haptics } from '../../lib/haptics';

interface RecurrenceException {
  id: number;
  exceptionDate: string;
  kind: 'cancelled' | 'replaced';
  replacementEventId: number | null;
  replacementTitle: string | null;
  replacementDate: string | null;
  note: string | null;
  createdAt: string;
}

interface Props {
  eventId: number;
  onChange?: () => void;
}

export default function RecurrenceExceptions({ eventId, onChange }: Props) {
  const [exceptions, setExceptions] = useState<RecurrenceException[]>([]);
  const [loading, setLoading] = useState(false);
  const [addDate, setAddDate] = useState('');
  const [addNote, setAddNote] = useState('');
  const [busy, setBusy] = useState(false);

  const loadExceptions = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/exceptions`, { credentials: 'include' });
      if (!res.ok) throw new Error('Ausnahmen konnten nicht geladen werden');
      const data = await res.json();
      setExceptions(data.exceptions ?? []);
    } catch (error) {
      haptics.error();
      toast.error(error instanceof Error ? error.message : 'Ausnahmen konnten nicht geladen werden');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExceptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const addException = async () => {
    if (busy || !addDate) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/exceptions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exceptionDate: addDate, kind: 'cancelled', note: addNote || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ausnahme konnte nicht angelegt werden');
      haptics.success();
      toast.success(`Termin am ${addDate} fällt aus.`);
      setAddDate('');
      setAddNote('');
      await loadExceptions();
      onChange?.();
    } catch (error) {
      haptics.error();
      toast.error(error instanceof Error ? error.message : 'Ausnahme konnte nicht angelegt werden');
    } finally {
      setBusy(false);
    }
  };

  const deleteException = async (id: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/exceptions/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ausnahme konnte nicht entfernt werden');
      haptics.success();
      toast.success('Ausnahme entfernt.');
      await loadExceptions();
      onChange?.();
    } catch (error) {
      haptics.error();
      toast.error(error instanceof Error ? error.message : 'Ausnahme konnte nicht entfernt werden');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-y border-border py-4" aria-labelledby="recurrence-exceptions-title">
      <div className="mb-2 flex items-center gap-2">
        <h3 id="recurrence-exceptions-title" className="bc-label">Serien-Ausnahmen</h3>
        <Sticker className="ml-auto">{exceptions.length === 0 ? 'keine' : `${exceptions.length} aktiv`}</Sticker>
      </div>
      <p className="mb-3 text-sm leading-relaxed text-text-dim">
        Einzelne Termine der Serie auslassen (z. B. „fällt am 14.09. aus“). Der Kalender blendet diese Tage aus, ohne die Serie zu ändern.
      </p>

      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-[10rem_1fr]">
        <Input
          type="date"
          aria-label="Datum der Ausnahme"
          value={addDate}
          onChange={(e) => setAddDate(e.target.value)}
          disabled={busy}
          className="[color-scheme:dark]"
        />
        <Input
          aria-label="Notiz zur Ausnahme"
          value={addNote}
          onChange={(e) => setAddNote(e.target.value)}
          placeholder="Notiz (optional)"
          maxLength={200}
          disabled={busy}
        />
      </div>
      <Button variant="secondary" size="sm" block icon={Plus} className="mt-2" disabled={busy || !addDate} onClick={addException}>
        Ausnahme hinzufügen
      </Button>

      <ul className="mt-3 divide-y divide-border">
        {loading ? (
          <li className="py-2 text-sm text-text-dim">Lädt …</li>
        ) : exceptions.length === 0 ? (
          <li className="py-2 text-sm text-text-dim">Keine Ausnahmen – alle geplanten Termine finden statt.</li>
        ) : (
          exceptions.map((ex) => (
            <li key={ex.id} className="flex items-center gap-3 py-1.5">
              <CalendarOff className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span className="shrink-0 text-sm font-semibold tabular-nums text-text">{ex.exceptionDate}</span>
              <Sticker tone="warning">Fällt aus</Sticker>
              <span className="min-w-0 flex-1 truncate text-sm text-text-dim">{ex.note}</span>
              <IconButton icon={Trash2} label={`Ausnahme am ${ex.exceptionDate} entfernen`} variant="danger" disabled={busy} onClick={() => deleteException(ex.id)} />
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
