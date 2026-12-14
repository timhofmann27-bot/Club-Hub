import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import Panel from '../ui/Panel';
import Toggle from '../ui/Toggle';

type PushPrefs = { reminders: boolean; digest: boolean; invitations: boolean; board: boolean };

const PREF_ROWS = [
  ['reminders', 'Frist-Erinnerungen', 'Erinnerungen an ausstehende Rückmeldungen.'],
  ['digest', 'Tages-Überblick', 'Morgendlicher Überblick mit heutigen Aktionen.'],
  ['invitations', 'Einladungen', 'Neue Einladungen und Erinnerungs-Stufen.'],
  ['board', 'Pinnwand-Beiträge', 'Benachrichtigungen bei neuen Beiträgen.'],
] as const;

// „Bis morgen 8:00 Uhr stummschalten“ – in der lokalen Zeitzone des Geräts.
function tomorrowAt8(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return d.toISOString();
}

const pickPrefs = (p: any): PushPrefs => ({ reminders: p.reminders, digest: p.digest, invitations: p.invitations, board: p.board });

/** Reiter „Benachrichtigungen“: persönliche Push-Einstellungen (für alle). */
export default function NotificationsTab() {
  const [dndActive, setDndActive] = useState(false);
  const [dndSaving, setDndSaving] = useState(false);
  const [prefs, setPrefs] = useState<PushPrefs>({ reminders: true, digest: true, invitations: true, board: true });
  const [prefsSaving, setPrefsSaving] = useState(false);

  useEffect(() => {
    fetch('/api/public/dnd', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setDndActive(d.active); })
      .catch(() => { /* DND-Status ist optional */ });
    fetch('/api/public/push-prefs', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => { if (p) setPrefs(pickPrefs(p)); })
      .catch(() => { /* Prefs optional */ });
  }, []);

  const toggleDnd = async () => {
    if (dndSaving) return;
    setDndSaving(true);
    const next = !dndActive;
    try {
      const res = await fetch('/api/public/dnd', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dnd_until: next ? tomorrowAt8() : null }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setDndActive(data.active);
      toast.success(next ? 'Nicht stören bis morgen 8:00 Uhr aktiviert' : 'Benachrichtigungen wieder aktiviert');
    } catch {
      toast.error('Fehler beim Ändern der Benachrichtigungen');
    } finally {
      setDndSaving(false);
    }
  };

  const togglePref = async (key: keyof PushPrefs) => {
    if (prefsSaving) return;
    setPrefsSaving(true);
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      const res = await fetch('/api/public/push-prefs', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error();
      setPrefs(pickPrefs(await res.json()));
    } catch {
      toast.error('Fehler beim Speichern');
    } finally {
      setPrefsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel label="Nicht stören">
        <Toggle
          checked={dndActive}
          onChange={() => toggleDnd()}
          label="Bis morgen 8:00 Uhr stummschalten"
          description="Erinnerungen und Tages-Überblick pausieren. Strafen kommen weiterhin an."
        />
        {dndActive && <p className="mt-2 text-sm text-text-dim">Benachrichtigungen sind bis morgen 8:00 Uhr pausiert.</p>}
      </Panel>

      <Panel label="Push-Benachrichtigungen">
        <p className="mb-2 text-sm text-text-muted">Welche Benachrichtigungen du auf dieses Gerät bekommst.</p>
        <div className="divide-y divide-border">
          {PREF_ROWS.map(([key, label, desc]) => (
            <Toggle
              key={key}
              className="py-2"
              checked={prefs[key]}
              onChange={() => togglePref(key)}
              disabled={prefsSaving}
              label={label}
              description={desc}
            />
          ))}
        </div>
      </Panel>
    </div>
  );
}
