import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ChevronRight, Trash2 } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import { Input, Select, Textarea } from '../ui/Field';
import AppearancePanel from './AppearancePanel';
import { putProfile, type Profile } from './profileData';

type EditableFields = Pick<Profile, 'name' | 'username' | 'skill_level' | 'bio' | 'interests'>;

interface ProfileEditTabProps {
  profile: Profile;
  onSaved: (fields: EditableFields) => void;
  avatarSaving: boolean;
  onRemoveAvatar: () => void;
}

/**
 * Reiter „Ändern“ – für Mitglieder und Admins gleich: Anzeigename,
 * Benutzername, Erfahrungslevel, Bio, Interessen, Profilbild und Darstellung.
 * Anmeldung (Passwort, Fingerabdruck, Konto löschen) liegt in den Einstellungen.
 */
export default function ProfileEditTab({ profile, onSaved, avatarSaving, onRemoveAvatar }: ProfileEditTabProps) {
  const [form, setForm] = useState<Required<{ [K in keyof EditableFields]: string }>>({
    name: profile.name || '',
    username: profile.username || '',
    skill_level: profile.skill_level || '',
    bio: profile.bio || '',
    interests: profile.interests || '',
  });
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await putProfile({ ...form, avatar_url: profile.avatar_url });
      onSaved(form);
      toast.success('Profil gespeichert');
    } catch (err: any) {
      toast.error(err.message || 'Fehler beim Speichern');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Panel label="Profil & Persönliches">
        <form onSubmit={save} className="space-y-4">
          <Input id="profil-name" label="Anzeigename" autoComplete="name" value={form.name} onChange={set('name')} />
          <Input id="profil-username" label="Benutzername" autoComplete="username" value={form.username} onChange={set('username')} />
          <Select id="profil-skill" label="Erfahrungslevel" value={form.skill_level} onChange={set('skill_level')}>
            <option value="">Nicht angegeben</option>
            <option value="Anfänger">Anfänger</option>
            <option value="Fortgeschritten">Fortgeschritten</option>
            <option value="Experte">Experte</option>
            <option value="Profi">Profi</option>
          </Select>
          <Textarea id="profil-bio" label="Bio" rows={3} placeholder="Erzähl etwas über dich …" value={form.bio} onChange={set('bio')} />
          <Input id="profil-interests" label="Interessen" placeholder="z. B. Wandern, Programmieren, Lesen …" value={form.interests} onChange={set('interests')} />
          <Button type="submit" variant="primary" block loading={saving}>
            {saving ? 'Speichert …' : 'Speichern'}
          </Button>
        </form>
        {profile.avatar_url && (
          <Button
            variant="ghost"
            size="sm"
            icon={Trash2}
            block
            className="mt-2 text-danger hover:text-danger"
            disabled={avatarSaving}
            onClick={onRemoveAvatar}
          >
            Profilbild entfernen
          </Button>
        )}
      </Panel>

      <AppearancePanel />

      <Panel padding="sm">
        <Link to="/einstellungen" className="flex min-h-11 items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-text">Passwort, Fingerabdruck & Konto</span>
            <span className="block text-sm text-text-dim">Anmeldung, Benachrichtigungen und Konto löschen findest du in den Einstellungen.</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
        </Link>
      </Panel>
    </>
  );
}
