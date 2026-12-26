import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Building2, Check, Plus } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Button, { ButtonLink } from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import { Input } from '../components/ui/Field';
import { useAuth } from '../contexts/AuthContext';
import { storeTeam } from '../lib/teamSelection.ts';
import { EVENT_TYPE_PRESETS, presetTypes } from '../lib/eventTypes.ts';
import { cn } from '../lib/utils';

/**
 * Formular zum Team-Gründen: Name + Art (Terminarten-Vorlage). Wer es
 * gründet, wird sein erster Admin. Wird auch in der Startseite für Konten
 * ohne Team verwendet (src/pages/JoinTeam.tsx).
 */
export function CreateTeamForm({ onCancel }: { onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState('gruppe');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return;
    setError('');
    setSaving(true);
    try {
      const res = await fetch('/api/public/teams', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), preset }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Team konnte nicht angelegt werden.');
        return;
      }
      storeTeam(data.id);
      toast.success('Team gegründet');
      window.location.assign('/');
    } catch {
      setError('Netzwerkfehler. Bitte noch einmal versuchen.');
    } finally {
      setSaving(false);
    }
  };

  const selectedTypes = presetTypes(preset)
    .filter((t) => t.active)
    .map((t) => t.label)
    .join(' · ');

  return (
    <form onSubmit={submit} className="space-y-5">
      <Input
        id="create-team-name"
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="z. B. FC Musterstadt e.V."
        maxLength={60}
        required
        hint="Steht auf euren Einladungs-Links und in der Team-Auswahl."
      />

      <div className="space-y-2">
        <span className="bc-label bc-label--plain" id="create-team-preset-label">Art des Teams</span>
        <p className="text-sm text-text-dim">Legt die Terminarten fest. Du kannst sie später unter Einstellungen → Verein ändern.</p>
        <div role="radiogroup" aria-labelledby="create-team-preset-label" className="grid gap-2 sm:grid-cols-2">
          {EVENT_TYPE_PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPreset(p.id)}
                className={cn(
                  'flex min-h-14 items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors',
                  active ? 'border-accent bg-accent-muted' : 'border-border bg-surface-elevated hover:border-border-strong',
                )}
              >
                <span
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                    active ? 'border-accent bg-accent text-accent-foreground' : 'border-border-strong text-transparent',
                  )}
                  aria-hidden="true"
                >
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-bold text-text">{p.label}</span>
                  <span className="block text-xs text-text-dim">{p.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        {selectedTypes && (
          <p className="text-sm text-text-dim">
            <span className="bc-label bc-label--plain mr-1.5">Terminarten</span>
            {selectedTypes}
          </p>
        )}
      </div>

      <p className="rounded-md border border-border bg-surface-muted p-3 text-sm leading-relaxed text-text-muted">
        Du wirst Admin des neuen Teams und kannst weitere Admins, Rollen und Einladungen verwalten.
      </p>

      {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}

      <div className="flex flex-col gap-2 sm:flex-row">
        {onCancel ? (
          <Button variant="secondary" block className="sm:flex-1" onClick={onCancel} disabled={saving}>
            Abbrechen
          </Button>
        ) : (
          <ButtonLink to="/" variant="secondary" block className="sm:flex-1">
            Abbrechen
          </ButtonLink>
        )}
        <Button
          type="submit"
          variant="primary"
          block
          className="sm:flex-[2]"
          icon={Plus}
          loading={saving}
          disabled={name.trim().length < 2}
        >
          Team gründen
        </Button>
      </div>
    </form>
  );
}

/**
 * /team-gruenden – ein eigenes Team anlegen (eigene Termine, Mitglieder,
 * Satzung). Zurzeit darf das nur der Betreiber (Team 1-Admin) bzw. bei
 * TEAM_CREATION=everyone alle Konten.
 */
export default function CreateTeamPage() {
  const { canCreateTeam, loading } = useAuth();

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader eyebrow="Team" title="Team gründen" />
        <p className="text-sm text-text-dim">Lädt …</p>
      </div>
    );
  }

  if (!canCreateTeam) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader eyebrow="Team" title="Team gründen" className="mb-4" />
        <Panel>
          <EmptyState
            icon={Building2}
            title="Neue Teams kann zurzeit nur der Betreiber anlegen"
            hint="Frag bei Bedarf den Betreiber oder tritt einem bestehenden Team mit einem Einladungs-Code bei."
            action={<ButtonLink to="/beitreten" variant="secondary">Team beitreten</ButtonLink>}
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        eyebrow="Team"
        title="Team gründen"
        subtitle="Ein eigener Bereich mit eigenen Terminen, Mitgliedern, Beiträgen und Strafen."
        className="mb-3"
      />
      <Panel label="Neues Team" padding="lg">
        <CreateTeamForm />
      </Panel>
    </div>
  );
}
