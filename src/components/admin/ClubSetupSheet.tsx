import { useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, ChevronRight } from 'lucide-react';
import Sheet from '../ui/Sheet';
import Button from '../ui/Button';
import { EventTypePicker, saveEventTypes } from '../settings/EventTypesPanel';
import { EVENT_TYPE_PRESETS, presetTypes, type EventTypeDef } from '../../lib/eventTypes';
import { useEventTypes, useEventTypesLoaded } from '../../lib/eventTypeStore';
import { safeGetItem, safeSetItem } from '../../lib/storage';
import { teamKey } from '../../lib/teamSelection';

const LATER_KEY = 'club-hub-setup-later';

/**
 * Ersteinrichtung für Admins: Vorlage wählen, Arten anpassen, fertig.
 * Meldet sich nur einmal – „Später“ gilt dauerhaft auf diesem Gerät, danach
 * liegt alles unter Einstellungen → Verein → Terminarten.
 */
export default function ClubSetupSheet() {
  const { configured } = useEventTypes();
  const loaded = useEventTypesLoaded();
  const [dismissed, setDismissed] = useState(() => safeGetItem(teamKey(LATER_KEY)) === '1');
  const [types, setTypes] = useState<EventTypeDef[] | null>(null);
  const [saving, setSaving] = useState(false);

  const later = () => {
    safeSetItem(teamKey(LATER_KEY), '1');
    setDismissed(true);
    toast('Du findest die Vorlagen unter Einstellungen → Verein.');
  };

  const save = async () => {
    if (!types) return;
    setSaving(true);
    try {
      await saveEventTypes(types);
      toast.success('Fertig eingerichtet');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet isOpen={loaded && !configured && !dismissed} onClose={later} desktopCenter lockClose={saving} title={types ? 'Was plant ihr?' : 'Was für eine Gruppe seid ihr?'}>
      {types ? (
        <div className="pb-1">
          <p className="mb-3 text-sm leading-relaxed text-text-muted">Tippe an, was ihr braucht. Du kannst das später jederzeit ändern.</p>
          <EventTypePicker types={types} onChange={setTypes} />
          <Button block className="mt-5" icon={Check} loading={saving} onClick={save}>Übernehmen</Button>
          <Button variant="ghost" block className="mt-1" icon={ArrowLeft} disabled={saving} onClick={() => setTypes(null)}>Andere Vorlage</Button>
        </div>
      ) : (
        <div className="pb-1">
          <p className="mb-3 text-sm leading-relaxed text-text-muted">Die Vorlage bringt passende Terminarten mit.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {EVENT_TYPE_PRESETS.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setTypes(presetTypes(p.id))}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md border border-border-strong bg-surface-elevated px-3 py-2 text-left transition-colors hover:border-accent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-semibold text-text">{p.label}</span>
                    <span className="block text-xs text-text-dim">{p.hint}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" block className="mt-2" onClick={later}>Später</Button>
        </div>
      )}
    </Sheet>
  );
}
