import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Copy, Database, Link2, LogOut, Pencil, Plus, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';
import Avatar from '../Avatar';
import ConfirmModal from '../ConfirmModal';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sticker from '../ui/Sticker';
import { Input, Select } from '../ui/Field';
import Toggle from '../ui/Toggle';
import Sheet from '../ui/Sheet';
import EmptyState from '../ui/EmptyState';
import EventTypesPanel from './EventTypesPanel';
import { useAuth } from '../../contexts/AuthContext';
import { clearTeam } from '../../lib/teamSelection.ts';

/**
 * Reiter „Verein“ (nur Admins): alles, was für den ganzen Verein gilt –
 * Name, Terminarten, Admins, Einladungs-Links, Level, automatische Erinnerungen, Backups.
 */
export default function ClubTab() {
  return (
    <div className="space-y-4">
      <TeamNamePanel />
      <EventTypesPanel />
      <AdminsPanel />
      <RolesPanel />
      <InvitesPanel />
      <LevelsPanel />
      <RemindersPanel />
      <BackupsPanel />
      <TeamDangerPanel />
    </div>
  );
}

/** fetch mit einheitlicher Meldung bei fehlender Berechtigung. */
async function adminFetch(url: string, init?: RequestInit): Promise<Response | null> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (res.status === 401 || res.status === 403) {
    toast.error('Keine Admin-Berechtigung');
    return null;
  }
  return res;
}

const jsonBody = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

async function errorText(res: Response): Promise<string> {
  const d = await res.json().catch(() => ({}));
  return d.error || 'Fehler';
}

interface AdminUser { id: number; username: string; name?: string | null; person_id?: number | null; avatar_url?: string | null; }
interface MemberOption { id: number; name: string; has_profile: number; }

function AdminsPanel() {
  const { currentUser } = useAuth();
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<AdminUser | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [memberId, setMemberId] = useState('');

  const load = () =>
    adminFetch('/api/admin/admins')
      .then((r) => (r && r.ok ? r.json() : []))
      .then((d) => setAdmins(Array.isArray(d) ? d : []))
      .catch((e) => console.warn('Fetch failed: /api/admin/admins', e));

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!showAdd) return;
    adminFetch('/api/admin/persons')
      .then((r) => (r && r.ok ? r.json() : []))
      .then((d) => setMembers(Array.isArray(d) ? d : []))
      .catch((e) => console.warn('Fetch failed: /api/admin/persons', e));
  }, [showAdd]);
  const candidates = members.filter((m) => m.has_profile && !admins.some((a) => a.person_id === m.id));

  const promote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberId) return;
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/admins/promote', { method: 'POST', ...jsonBody({ personId: Number(memberId) }) });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      toast.success('Mitglied ist jetzt Admin');
      setMemberId('');
      setShowAdd(false);
      load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || password.length < 8) return;
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/admins', { method: 'POST', ...jsonBody({ username, password }) });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      toast.success('Admin erstellt');
      setUsername('');
      setPassword('');
      setShowAdd(false);
      load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (toDelete === null) return;
    try {
      const res = await adminFetch(`/api/admin/admins/${toDelete.id}`, { method: 'DELETE' });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      toast.success('Admin-Rechte entzogen');
      load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setToDelete(null);
    }
  };

  return (
    <Panel
      label="Admins"
      action={
        <Button variant="ghost" size="sm" icon={showAdd ? X : UserPlus} className="-mr-2" onClick={() => setShowAdd((v) => !v)}>
          {showAdd ? 'Schließen' : 'Hinzufügen'}
        </Button>
      }
    >
      {showAdd && (
        <form onSubmit={promote} className="mb-4 space-y-3 border-b border-border pb-4">
          <Select id="new-admin-member" label="Mitglied zum Admin machen" hint="Die Anmeldung bleibt dieselbe." value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">{candidates.length ? 'Mitglied wählen' : 'Kein Mitglied mit Konto vorhanden'}</option>
            {candidates.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
          <Button type="submit" block icon={Check} loading={saving} disabled={!memberId}>Zum Admin machen</Button>
        </form>
      )}
      {showAdd && (
        <form onSubmit={create} className="mb-4 space-y-3 border-b border-border pb-4">
          <p className="text-sm text-text-muted">Oder ein neues Konto mit Admin-Rechten anlegen:</p>
          <Input id="new-admin-username" label="Benutzername" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="z. B. tom_orga" />
          <Input id="new-admin-password" label="Start-Passwort" hint="Mindestens 8 Zeichen" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <Button type="submit" variant="secondary" block icon={Check} loading={saving} disabled={!username || password.length < 8}>Neues Admin-Konto anlegen</Button>
        </form>
      )}
      {admins.length === 0 ? (
        <p className="py-4 text-center text-sm text-text-dim">Keine weiteren Admins.</p>
      ) : (
        <ul className="divide-y divide-border">
          {admins.map((admin) => (
            <li key={admin.id} className="flex items-center gap-3 py-2">
              <Avatar name={admin.username} avatarUrl={admin.avatar_url ?? null} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">@{admin.username}</span>
              {currentUser && admin.id === currentUser.id ? (
                <Sticker tone="accent">Du</Sticker>
              ) : (
                <IconButton icon={Trash2} label={`@${admin.username} die Admin-Rechte entziehen`} variant="danger" onClick={() => setToDelete(admin)} />
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmModal
        isOpen={toDelete !== null}
        title="Admin-Rechte entziehen"
        message={`@${toDelete?.username ?? ''} bleibt Mitglied und kann sich weiter anmelden, sieht aber die Verwaltung nicht mehr.`}
        confirmLabel="Rechte entziehen"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </Panel>
  );
}

function InvitesPanel() {
  const [invites, setInvites] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [maxUses, setMaxUses] = useState(25);
  const [needsApproval, setNeedsApproval] = useState(false);

  const load = () =>
    adminFetch('/api/auth/invites')
      .then((r) => (r && r.ok ? r.json() : []))
      .then((d) => setInvites(Array.isArray(d) ? d : []))
      .catch((e) => console.warn('Fetch failed: /api/auth/invites', e));

  useEffect(() => { load(); }, []);

  const create = async () => {
    setCreating(true);
    try {
      const res = await adminFetch('/api/auth/invite', { method: 'POST', ...jsonBody({ role: 'member', maxUses, needsApproval }) });
      if (!res) return;
      if (!res.ok) throw new Error('Fehler beim Erstellen');
      await load();
      toast.success('Einladung erstellt');
      setShowCreate(false);
    } catch (err: any) {
      toast.error(err.message || 'Fehler beim Erstellen');
    } finally {
      setCreating(false);
    }
  };

  const remove = async (id: number) => {
    try {
      const res = await adminFetch('/api/auth/invite/' + id, { method: 'DELETE' });
      if (res) await load();
    } catch (e) {
      console.warn('Delete invite failed:', e);
    }
  };

  const copyLink = (code: string) => {
    const link = `${window.location.origin}/beitreten/${code}`;
    navigator.clipboard.writeText(link).then(() => toast.success('Link kopiert!')).catch(() => {});
  };

  return (
    <Panel
      label="Einladungs-Links"
      action={
        <Button variant="ghost" size="sm" icon={showCreate ? X : Plus} className="-mr-2" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Schließen' : 'Neu'}
        </Button>
      }
    >
      {showCreate && (
        <div className="mb-4 space-y-3 border-b border-border pb-4">
          <Select id="invite-max-uses" label="Wie oft verwendbar?" value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))}>
            {[1, 3, 5, 10, 25, 50].map((n) => <option key={n} value={n}>{n}×</option>)}
          </Select>
          <Toggle
            checked={needsApproval}
            onChange={setNeedsApproval}
            label="Beitritt erst bestätigen"
            description="Wer den Link nutzt, wartet auf deine Bestätigung unter Mitglieder → Anfragen."
          />
          <Button block icon={Link2} loading={creating} onClick={create}>Link erzeugen</Button>
        </div>
      )}
      {invites.length === 0 ? (
        <p className="py-4 text-center text-sm text-text-dim">Keine aktiven Einladungs-Links.</p>
      ) : (
        <ul className="divide-y divide-border">
          {invites.map((inv) => (
            <li key={inv.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <code className="block truncate font-mono text-sm font-bold tracking-wider text-accent">{inv.code}</code>
                <p className="text-xs text-text-dim">
                  {inv.used_count}/{inv.max_uses} verwendet
                  {inv.used_count >= inv.max_uses ? ' · aufgebraucht'
                    : inv.expires_at && ` · ${new Date(inv.expires_at) < new Date() ? 'abgelaufen am' : 'läuft ab'} ${new Date(inv.expires_at).toLocaleDateString('de-DE')}`}
                  {!!inv.needs_approval && ' · mit Bestätigung'}
                </p>
              </div>
              <IconButton icon={Copy} label={`Link ${inv.code} kopieren`} onClick={() => copyLink(inv.code)} />
              <IconButton icon={Trash2} label={`Link ${inv.code} löschen`} variant="danger" onClick={() => remove(inv.id)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Steht auf dem Einladungs-Link: „FC Musterstadt beitreten?“ */
function TeamNamePanel() {
  const { team } = useAuth();
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/admin/system-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) { setName(d.team_name || ''); setSaved(d.team_name || ''); } })
      .catch((e) => console.warn('Fetch failed: /api/admin/system-settings', e));
  }, [team?.id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/system-settings', { method: 'POST', ...jsonBody({ team_name: next }) });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      setName(next);
      setSaved(next);
      toast.success('Name gespeichert');
    } catch (err: any) {
      toast.error(err.message || 'Fehler beim Speichern');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel label="Name">
      <form onSubmit={save} className="space-y-4">
        <Input id="team-name" label="Name von Verein oder Team" maxLength={60} value={name} onChange={(e) => setName(e.target.value)}
          placeholder="z. B. FC Musterstadt" hint="Steht auf euren Einladungs-Links." />
        <Button type="submit" block icon={Check} loading={saving} disabled={saved === null || name.trim() === saved}>Speichern</Button>
      </form>
    </Panel>
  );
}

interface RoleRow {
  id: number;
  name: string;
  can_finance: boolean;
  person_ids: number[];
}

const ROLE_PRESETS = [
  { name: 'Trainer', can_finance: false },
  { name: 'Co-Trainer', can_finance: false },
  { name: 'Schatzmeister', can_finance: true },
  { name: 'Jugendbetreuer', can_finance: false },
  { name: 'Kapitän', can_finance: false },
];

/**
 * Rollen (Trainer, Schatzmeister …) anlegen und pflegen. Zugeordnet werden
 * sie in der Mitgliederliste; Rollen mit Kassenrecht dürfen Strafen vergeben
 * und Beiträge verwalten (Satzung).
 */
function RolesPanel() {
  const [roles, setRoles] = useState<RoleRow[] | null>(null);
  const [editing, setEditing] = useState<RoleRow | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', can_finance: false });
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<RoleRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = () =>
    adminFetch('/api/admin/team-roles')
      .then((r) => (r && r.ok ? r.json() : []))
      .then((d) => setRoles(Array.isArray(d) ? d : []))
      .catch((e) => console.warn('Fetch failed: /api/admin/team-roles', e));

  useEffect(() => { load(); }, []);

  const openNew = () => {
    setForm({ name: '', can_finance: false });
    setEditing('new');
  };

  const openEdit = (role: RoleRow) => {
    setForm({ name: role.name, can_finance: role.can_finance });
    setEditing(role);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || form.name.trim().length < 2) return;
    setSaving(true);
    try {
      const body = { name: form.name.trim(), can_finance: form.can_finance };
      const res =
        editing === 'new'
          ? await adminFetch('/api/admin/team-roles', { method: 'POST', ...jsonBody(body) })
          : await adminFetch(`/api/admin/team-roles/${editing.id}`, { method: 'PUT', ...jsonBody(body) });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      toast.success(editing === 'new' ? 'Rolle angelegt' : 'Rolle gespeichert');
      setEditing(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const quickAdd = async (preset: { name: string; can_finance: boolean }) => {
    try {
      const res = await adminFetch('/api/admin/team-roles', { method: 'POST', ...jsonBody(preset) });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      toast.success(`Rolle „${preset.name}“ angelegt`);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      const res = await adminFetch(`/api/admin/team-roles/${toDelete.id}`, { method: 'DELETE' });
      if (!res) return;
      if (!res.ok) throw new Error(await errorText(res));
      toast.success('Rolle gelöscht');
      setToDelete(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const missingPresets =
    roles === null
      ? []
      : roles.length === 0
        ? ROLE_PRESETS
        : ROLE_PRESETS.filter((p) => !roles.some((r) => r.name.toLocaleLowerCase('de') === p.name.toLocaleLowerCase('de')));

  return (
    <Panel
      label="Rollen"
      action={
        <Button variant="ghost" size="sm" icon={Plus} className="-mr-2" onClick={openNew}>
          Neu
        </Button>
      }
    >
      <p className="mb-3 text-sm leading-relaxed text-text-muted">
        Rollen wie Trainer oder Schatzmeister werden in der Mitgliederliste vergeben. Rollen mit Kassenrecht
        dürfen Strafen vergeben und Beiträge verwalten.
      </p>

      {roles === null ? (
        <p className="py-2 text-sm text-text-dim">Wird geladen …</p>
      ) : roles.length === 0 ? (
        <EmptyState
          compact
          icon={ShieldCheck}
          title="Noch keine Rollen"
          hint="Starte mit einer Vorlage oder lege eine eigene Rolle an."
        />
      ) : (
        <ul className="divide-y divide-border">
          {roles.map((role) => (
            <li key={role.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-sm text-text">{role.name}</span>
                  {role.can_finance && <Sticker tone="info">Kasse</Sticker>}
                </div>
                <p className="text-xs text-text-dim">
                  {role.person_ids.length === 0
                    ? 'Niemand zugeordnet'
                    : `${role.person_ids.length} ${role.person_ids.length === 1 ? 'Mitglied' : 'Mitglieder'}`}
                </p>
              </div>
              <IconButton icon={Pencil} label={`Rolle „${role.name}“ bearbeiten`} onClick={() => openEdit(role)} />
              <IconButton icon={Trash2} label={`Rolle „${role.name}“ löschen`} variant="danger" onClick={() => setToDelete(role)} />
            </li>
          ))}
        </ul>
      )}

      {missingPresets.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="bc-label bc-label--plain mb-2">Vorlagen</p>
          <div className="flex flex-wrap gap-2">
            {missingPresets.map((p) => (
              <Button key={p.name} variant="secondary" size="sm" icon={Plus} onClick={() => void quickAdd(p)}>
                {p.name}
              </Button>
            ))}
          </div>
        </div>
      )}

      <Sheet
        isOpen={editing !== null}
        onClose={() => !saving && setEditing(null)}
        lockClose={saving}
        desktopCenter
        title={editing === 'new' ? 'Neue Rolle' : 'Rolle bearbeiten'}
      >
        <form onSubmit={save} className="space-y-4 pb-1">
          <Input
            id="role-name"
            label="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="z. B. Trainer"
            minLength={2}
            maxLength={30}
            required
          />
          <Toggle
            checked={form.can_finance}
            onChange={(v) => setForm({ ...form, can_finance: v })}
            label="Kassenrecht"
            description="Darf in der Satzung Strafen vergeben, als bezahlt markieren und Beiträge verwalten."
          />
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>
              Abbrechen
            </Button>
            <Button type="submit" icon={Check} loading={saving} disabled={form.name.trim().length < 2}>
              Speichern
            </Button>
          </div>
        </form>
      </Sheet>

      <ConfirmModal
        isOpen={toDelete !== null}
        title="Rolle löschen?"
        message={`Die Rolle „${toDelete?.name ?? ''}“ wird gelöscht${toDelete && toDelete.person_ids.length > 0 ? ' und allen Mitgliedern entzogen' : ''}. Bereits vergebene Strafen bleiben unverändert.`}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
        pending={deleting}
      />
    </Panel>
  );
}

/** Team verlassen oder (außer dem ersten Team) endgültig löschen. */
function TeamDangerPanel() {
  const { team } = useAuth();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [typedName, setTypedName] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const leave = async () => {
    setLeaving(true);
    try {
      const res = await fetch('/api/public/teams/leave', { method: 'POST', credentials: 'include' });
      if (!res.ok) throw new Error(await errorText(res));
      clearTeam();
      window.location.assign('/');
    } catch (err: any) {
      toast.error(err.message || 'Team konnte nicht verlassen werden');
      setLeaving(false);
      setLeaveOpen(false);
    }
  };

  const deleteTeam = async () => {
    setDeleting(true);
    try {
      const res = await fetch('/api/public/teams/current', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: typedName.trim() }),
      });
      if (!res.ok) throw new Error(await errorText(res));
      clearTeam();
      window.location.assign('/');
    } catch (err: any) {
      toast.error(err.message || 'Team konnte nicht gelöscht werden');
      setDeleting(false);
      setDeleteOpen(false);
    }
  };

  if (!team) return null;
  const isDefaultTeam = team.id === '1';
  const nameMatches =
    !!team.name && typedName.trim().toLocaleLowerCase('de') === team.name.toLocaleLowerCase('de');

  return (
    <Panel label="Team">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text">Team verlassen</p>
            <p className="text-sm text-text-muted">
              Du verlierst den Zugang zu „{team.name || 'diesem Team'}“. Dein Konto bleibt bestehen.
            </p>
          </div>
          <Button variant="secondary" size="sm" icon={LogOut} onClick={() => setLeaveOpen(true)}>
            Verlassen
          </Button>
        </div>

        {!isDefaultTeam && (
          <div className="space-y-3 border-t border-border pt-4">
            <div>
              <p className="text-sm font-semibold text-danger">Team endgültig löschen</p>
              <p className="text-sm text-text-muted">
                Alle Termine, Mitglieder, Beiträge und Strafen dieses Teams werden gelöscht. Das lässt sich nicht
                rückgängig machen. Zur Bestätigung den Teamnamen genau eintippen.
              </p>
            </div>
            <Input
              id="delete-team-name"
              label={`Teamname (${team.name})`}
              autoComplete="off"
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
            />
            <Button
              variant="danger"
              block
              icon={Trash2}
              disabled={!nameMatches}
              onClick={() => setDeleteOpen(true)}
            >
              Team löschen
            </Button>
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={leaveOpen}
        title="Team verlassen?"
        message={`Du verlierst den Zugang zu „${team.name || 'diesem Team'}“. Du kannst später mit einem Einladungs-Code wieder beitreten.`}
        confirmLabel="Verlassen"
        tone="accent"
        onConfirm={() => void leave()}
        onCancel={() => setLeaveOpen(false)}
        pending={leaving}
      />

      <ConfirmModal
        isOpen={deleteOpen}
        title="Team endgültig löschen?"
        message={`„${team.name}“ wird mit allen Daten gelöscht – für alle Mitglieder. Das lässt sich nicht rückgängig machen.`}
        confirmLabel="Endgültig löschen"
        onConfirm={() => void deleteTeam()}
        onCancel={() => setDeleteOpen(false)}
        pending={deleting}
      />
    </Panel>
  );
}

function LevelsPanel() {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/admin/system-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setEnabled(d.levels_enabled !== '0'); })
      .catch((e) => console.warn('Fetch failed: /api/admin/system-settings', e));
  }, []);

  const change = async (next: boolean) => {
    setEnabled(next);
    try {
      const res = await adminFetch('/api/admin/system-settings', { method: 'POST', ...jsonBody({ levels_enabled: next ? '1' : '0' }) });
      if (!res?.ok) throw new Error('Fehler beim Speichern');
      toast.success(next ? 'Level eingeschaltet' : 'Level ausgeschaltet');
    } catch (err: any) {
      setEnabled(!next);
      toast.error(err.message || 'Fehler beim Speichern');
    }
  };

  return (
    <Panel label="Level">
      <Toggle
        checked={enabled ?? true}
        onChange={change}
        disabled={enabled === null}
        label="Level und Rangliste anzeigen"
        description="Mitglieder sammeln Punkte fürs Mitmachen. Erfolge und Coins bleiben auch ohne Level."
      />
    </Panel>
  );
}

function RemindersPanel() {
  const [reminderHours, setReminderHours] = useState('24');
  const [digestHour, setDigestHour] = useState('7');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/admin/system-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        if (d.deadline_reminder_hours) setReminderHours(d.deadline_reminder_hours);
        if (d.daily_digest_enabled === '0') setDigestHour('0');
        else if (d.daily_digest_hour) setDigestHour(d.daily_digest_hour);
      })
      .catch((e) => console.warn('Fetch failed: /api/admin/system-settings', e));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/system-settings', {
        method: 'POST',
        ...jsonBody({
          deadline_reminder_hours: reminderHours,
          daily_digest_enabled: digestHour === '0' ? '0' : '1',
          daily_digest_hour: digestHour === '0' ? '7' : digestHour,
        }),
      });
      if (!res) return;
      if (!res.ok) throw new Error('Fehler beim Speichern');
      toast.success('Erinnerungen gespeichert');
    } catch (err: any) {
      toast.error(err.message || 'Fehler beim Speichern');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel label="Automatische Erinnerungen">
      <form onSubmit={save} className="space-y-4">
        <Select id="settings-reminder" label="Erinnerung an offene Rückmeldungen" value={reminderHours} onChange={(e) => setReminderHours(e.target.value)}>
          <option value="12">12 Stunden vor Fristablauf</option>
          <option value="24">24 Stunden vor Fristablauf (1 Tag)</option>
          <option value="48">48 Stunden vor Fristablauf (2 Tage)</option>
          <option value="72">72 Stunden vor Fristablauf (3 Tage)</option>
          <option value="96">96 Stunden vor Fristablauf (4 Tage)</option>
        </Select>
        <Select
          id="settings-digest"
          label="Tages-Überblick (Push am Morgen)"
          hint="Persönlicher Push mit heutigen Aktionen, offenen Rückmeldungen und Terminabstimmungen – nur an Mitglieder mit aktivierten Benachrichtigungen."
          value={digestHour}
          onChange={(e) => setDigestHour(e.target.value)}
        >
          <option value="0">Deaktiviert</option>
          <option value="6">06:00 Uhr</option>
          <option value="7">07:00 Uhr</option>
          <option value="8">08:00 Uhr</option>
          <option value="9">09:00 Uhr</option>
        </Select>
        <Button type="submit" block icon={Check} loading={saving}>Speichern</Button>
      </form>
    </Panel>
  );
}

type Backup = { filename: string; size: number; createdAt: string };

function BackupsPanel() {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [creating, setCreating] = useState(false);

  const load = () =>
    fetch('/api/admin/backups', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setBackups(Array.isArray(d) ? d : []))
      .catch((e) => console.warn('Fetch failed: /api/admin/backups', e));

  useEffect(() => { load(); }, []);

  const create = async () => {
    setCreating(true);
    try {
      const res = await fetch('/api/admin/backups', { method: 'POST', credentials: 'include' });
      if (!res.ok) {
        toast.error((await res.json().catch(() => ({}))).error || 'Fehler beim Erstellen des Backups');
        return;
      }
      const data = await res.json();
      toast.success(`Backup erstellt: ${data.backup?.filename || 'Erfolg'}`);
      load();
    } catch (e) {
      console.warn('Backup creation failed:', e);
      toast.error('Netzwerkfehler beim Backup');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Panel label="Datenbank-Backups">
      <p className="text-sm leading-relaxed text-text-muted">Atomare SQLite-Backups; die letzten 10 Stände werden aufbewahrt.</p>
      <Button variant="secondary" block className="mt-3" icon={Database} loading={creating} onClick={create}>
        {creating ? 'Backup wird erstellt …' : 'Backup jetzt erstellen'}
      </Button>
      <p className="bc-label bc-label--plain mb-1 mt-4">Vorhandene Backups</p>
      {backups.length === 0 ? (
        <p className="py-2 text-sm text-text-dim">Noch keine Backups vorhanden.</p>
      ) : (
        <ul className="divide-y divide-border">
          {backups.map((b) => (
            <li key={b.filename} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs text-text">{b.filename}</p>
                <p className="text-xs text-text-dim">{new Date(b.createdAt).toLocaleString('de-DE')}</p>
              </div>
              <Sticker>
                {b.size < 1024 * 1024 ? `${(b.size / 1024).toFixed(1)} KB` : `${(b.size / (1024 * 1024)).toFixed(2)} MB`}
              </Sticker>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
