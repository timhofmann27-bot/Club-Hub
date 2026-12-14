import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import Panel from '../ui/Panel';
import { Select } from '../ui/Field';
import { useAuth } from '../../contexts/AuthContext';

type Slot = 'theme' | 'title' | 'calling_card';
interface OwnedItem { id: string; type: Slot; name: string }
interface Owned { items: OwnedItem[]; equipped: Record<Slot, string | null> }

const SLOTS: { slot: Slot; label: string; field: 'themeId' | 'titleId' | 'callingCardId'; none: string }[] = [
  { slot: 'theme', label: 'App-Design', field: 'themeId', none: 'Vereinsrunde (hell)' },
  { slot: 'title', label: 'Titel', field: 'titleId', none: 'Kein Titel' },
  { slot: 'calling_card', label: 'Profilbanner', field: 'callingCardId', none: 'Standard-Banner' },
];

/**
 * Früher im virtuellen Shop gekaufte Designs, Titel und Banner wechseln
 * oder ablegen. Kaufen geht nicht mehr – das Panel erscheint nur, wenn
 * jemand etwas besitzt.
 */
export default function AppearancePanel() {
  const { refetch } = useAuth();
  const [owned, setOwned] = useState<Owned | null>(null);
  const [saving, setSaving] = useState<Slot | null>(null);

  useEffect(() => {
    fetch('/api/public/shop/owned', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setOwned(d))
      .catch(() => setOwned(null));
  }, []);

  if (!owned || owned.items.length === 0) return null;

  const change = async (slot: Slot, field: string, value: string) => {
    setSaving(slot);
    try {
      const res = await fetch('/api/public/shop/equip', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value || null }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      setOwned((o) => o && { ...o, equipped: { ...o.equipped, [slot]: value || null } });
      await refetch?.();
      toast.success('Darstellung gespeichert');
    } catch (e: any) {
      toast.error(e?.message || 'Konnte nicht gespeichert werden');
    } finally {
      setSaving(null);
    }
  };

  return (
    <Panel label="Darstellung">
      <p className="mb-3 text-sm text-text-dim">Deine bisher gesammelten Designs, Titel und Banner.</p>
      <div className="space-y-4">
        {SLOTS.map(({ slot, label, field, none }) => {
          const options = owned.items.filter((i) => i.type === slot);
          if (options.length === 0) return null;
          return (
            <Select
              key={slot}
              id={`appearance-${slot}`}
              label={label}
              value={owned.equipped[slot] ?? ''}
              disabled={saving !== null}
              onChange={(e) => change(slot, field, e.target.value)}
            >
              <option value="">{none}</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          );
        })}
      </div>
    </Panel>
  );
}
