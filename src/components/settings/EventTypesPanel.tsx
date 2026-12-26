import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Plus } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import { Input, Select } from '../ui/Field';
import { cn } from '../../lib/utils';
import {
  DEFAULT_EVENT_TYPE, EVENT_TYPE_PRESETS, MAX_EVENT_TYPES, MAX_LABEL_LENGTH,
  createCustomType, mergeEventTypes, presetTypes, type EventTypeDef,
} from '../../lib/eventTypes';
import { setEventTypeConfig, useEventTypes } from '../../lib/eventTypeStore';

export async function saveEventTypes(types: EventTypeDef[]): Promise<void> {
  const res = await fetch('/api/admin/event-types', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ types }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Speichern fehlgeschlagen');
  setEventTypeConfig(data);
}

/** Arten an- und abwählen, eigene ergänzen. */
export function EventTypePicker({ types, onChange }: { types: EventTypeDef[]; onChange: (types: EventTypeDef[]) => void }) {
  const [label, setLabel] = useState('');
  const clean = label.trim();
  const add = () => {
    if (!clean) return;
    const existing = types.find((t) => t.label.toLowerCase() === clean.toLowerCase());
    if (existing) onChange(types.map((t) => (t === existing ? { ...t, active: true } : t)));
    else onChange([...types, createCustomType(clean, types)]);
    setLabel('');
  };
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Terminarten auswählen">
        {types.filter((t) => t.key !== DEFAULT_EVENT_TYPE).map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.active}
            onClick={() => onChange(types.map((o) => (o.key === t.key ? { ...o, active: !o.active } : o)))}
            className={cn(
              'inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-semibold transition-colors',
              t.active ? 'border-accent bg-accent text-accent-foreground' : 'border-border-strong bg-surface-elevated text-text-muted hover:text-text',
            )}
          >
            {t.active ? <Check className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-4 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            id="event-type-new"
            label="Eigene Art"
            value={label}
            maxLength={MAX_LABEL_LENGTH}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            placeholder="z. B. Elternabend"
          />
        </div>
        <Button variant="secondary" icon={Plus} disabled={!clean || types.length >= MAX_EVENT_TYPES} onClick={add}>Hinzufügen</Button>
      </div>
    </>
  );
}

/** Einstellungen → Verein: Terminarten jederzeit ändern oder eine Vorlage dazuladen. */
export default function EventTypesPanel() {
  const config = useEventTypes();
  const [types, setTypes] = useState(config.types);
  const [saving, setSaving] = useState(false);
  useEffect(() => setTypes(config.types), [config]);
  const dirty = JSON.stringify(types) !== JSON.stringify(config.types);

  const save = async () => {
    setSaving(true);
    try {
      await saveEventTypes(types);
      toast.success('Terminarten gespeichert');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel label="Terminarten">
      <p className="mb-3 text-sm leading-relaxed text-text-muted">
        Diese Arten stehen beim Anlegen eines Termins zur Wahl. „Termin“ gibt es immer. Abgewählte Arten bleiben an alten Terminen stehen.
      </p>
      <EventTypePicker types={types} onChange={setTypes} />
      <div className="mt-4">
        <Select
          id="event-type-preset"
          label="Vorlage dazuladen"
          value=""
          onChange={(e) => setTypes((t) => mergeEventTypes(t, presetTypes(e.target.value)))}
        >
          <option value="" disabled>Vorlage wählen …</option>
          {EVENT_TYPE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </Select>
      </div>
      <Button block className="mt-4" icon={Check} loading={saving} disabled={!dirty} onClick={save}>Speichern</Button>
    </Panel>
  );
}
