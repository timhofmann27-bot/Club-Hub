import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { CalendarPlus, Check, ChevronRight, Edit2, ExternalLink, FileText, Plus, Search, Send, ShieldCheck, Trash2, Users, X } from "lucide-react";
import Panel from "../ui/Panel";
import Button, { ButtonLink } from "../ui/Button";
import Sticker from "../ui/Sticker";
import Sheet from "../ui/Sheet";
import EmptyState from "../ui/EmptyState";
import ActionMenu from "../ui/ActionMenu";
import { Input, Select, Textarea } from "../ui/Field";
import { ListSkeleton } from "../ui/Skeleton";
import ConfirmModal from "../ConfirmModal";
import Avatar from "../Avatar";
import type { Person } from "./personTypes";

/* ═══════════════════════════════════════════════════════
   Mitglieds-Zeile (Klick öffnet Profil; Admin-Menü daneben)
   ═══════════════════════════════════════════════════════ */
function PersonRow({
  person,
  onEdit,
  onDelete,
  onInviteAll,
  onRoles,
  isAdmin,
}: {
  person: Person;
  onEdit: (p: Person) => void;
  onDelete: (id: number) => void;
  onInviteAll: (p: Person) => void;
  onRoles: (p: Person) => void;
  isAdmin: boolean;
}) {
  const navigate = useNavigate();

  return (
    <li className="flex items-center gap-2 pl-4 pr-2">
      <Link to={`/profil/${person.id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2">
        <Avatar name={person.name} avatarUrl={person.avatar_url ?? null} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-semibold text-text">{person.name}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm text-text-dim">{person.username ? `@${person.username}` : "Kein Benutzername"}</span>
          </span>
          {person.roles && person.roles.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {person.roles.map((role) => (
                <Sticker key={role} tone="info">{role}</Sticker>
              ))}
            </span>
          )}
        </span>
      </Link>
      {isAdmin ? (
        <ActionMenu
          triggerLabel={`Aktionen für ${person.name}`}
          triggerTitle="Aktionen"
          items={[
            { label: "Profil öffnen", icon: ExternalLink, onClick: () => navigate(`/profil/${person.id}`) },
            { label: "Rollen", icon: ShieldCheck, onClick: () => onRoles(person) },
            { label: "Bearbeiten", icon: Edit2, onClick: () => onEdit(person) },
            { label: person.has_profile === 0 ? "Einladen erst mit App-Profil" : "Zu allen Aktionen einladen", icon: Send, disabled: person.has_profile === 0, onClick: () => onInviteAll(person) },
            { label: "Löschen", icon: Trash2, danger: true, onClick: () => onDelete(person.id) },
          ]}
        />
      ) : (
        <ChevronRight className="mr-2 h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
      )}
    </li>
  );
}

/* ═══════════════════════════════════════════════════════
   Mitgliederliste: A–Z-Trenner (sticky) + kompakte Zeilen
   ═══════════════════════════════════════════════════════ */
function MembersList({
  members,
  onEdit,
  onDelete,
  onInviteAll,
  onRoles,
  isAdmin,
}: {
  members: Person[];
  onEdit: (p: Person) => void;
  onDelete: (id: number) => void;
  onInviteAll: (p: Person) => void;
  onRoles: (p: Person) => void;
  isAdmin: boolean;
}) {
  const { grouped, groupKeys } = useMemo(() => {
    const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const grouped = sorted.reduce<Record<string, Person[]>>((acc, member) => {
      const letter = member.name.trim().charAt(0).toUpperCase();
      const groupKey = /^[A-ZÄÖÜ]$/.test(letter) ? letter : '#';
      (acc[groupKey] ||= []).push(member);
      return acc;
    }, {});
    const groupKeys = Object.keys(grouped).sort((a, b) => {
      if (a === '#') return 1;
      if (b === '#') return -1;
      return a.localeCompare(b, 'de');
    });
    return { grouped, groupKeys };
  }, [members]);

  return (
    <div className="rounded-lg border border-border bg-surface-muted">
      {groupKeys.map((key) => (
        <section key={key} aria-label={`Buchstabe ${key}`} className="[&:first-child>h2]:rounded-t-lg [&:first-child>h2]:border-t-0">
          <h2 className="sticky top-[var(--app-header-h)] z-20 border-y border-border bg-surface-elevated px-4 py-1 font-display text-micro font-bold uppercase tracking-[0.14em] text-accent">
            {key}
          </h2>
          <ul className="divide-y divide-border">
            {grouped[key].map((member) => (
              <PersonRow
                key={member.id}
                person={member}
                onEdit={onEdit}
                onDelete={onDelete}
                onInviteAll={onInviteAll}
                onRoles={onRoles}
                isAdmin={isAdmin}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ════════════════════════════════════════════════════════
   Person Form (Edit/Create)
   ═══════════════════════════════════════════════════════ */
function PersonForm({
  editingMember,
  onClose,
  onSave,
}: {
  editingMember: Person | null;
  onClose: () => void;
  onSave: (d: {
    name: string;
    username: string;
    notes: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState(editingMember?.name || "");
  const [username, setUsername] = useState(editingMember?.username || "");
  const [notes, setNotes] = useState(editingMember?.notes || "");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Name erforderlich");
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        username: username.trim(),
        notes: notes.trim(),
      });
    } catch {}
    setSaving(false);
  };

  return (
    <Sheet isOpen onClose={onClose} desktopCenter lockClose={saving} title={editingMember ? "Mitglied bearbeiten" : "Neues Mitglied"}>
      <form onSubmit={handleSubmit} className="space-y-4 pb-1">
        {(name || editingMember) && (
          <div className="flex items-center gap-3">
            <Avatar name={name || editingMember?.name || "?"} avatarUrl={editingMember?.avatar_url ?? null} size="lg" />
            <span className="min-w-0 truncate font-display text-[1.0625rem] font-bold text-text">{name || editingMember?.name}</span>
          </div>
        )}
        <Input id="person-name" label="Name" required autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Vorname Nachname" />
        <Input id="person-username" label="Benutzername (optional)" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="z. B. max.mustermann" />
        <Textarea id="person-notes" label="Interne Notizen (optional)" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nur für die Orga sichtbar" />
        <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={saving}>Abbrechen</Button>
          <Button type="submit" icon={Check} loading={saving} disabled={!name.trim()}>
            {editingMember ? "Speichern" : "Anlegen"}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}


interface RoleOption {
  id: number;
  name: string;
  can_finance: boolean;
  person_ids: number[];
}

/** Sheet: Rollen (Trainer, Schatzmeister …) für ein Mitglied auswählen. */
function RoleAssignSheet({
  person,
  onClose,
  onSaved,
}: {
  person: Person;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [roles, setRoles] = useState<RoleOption[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/admin/team-roles', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        if (!alive) return;
        const list: RoleOption[] = Array.isArray(d) ? d : [];
        setRoles(list);
        setSelected(list.filter((r) => r.person_ids.includes(person.id)).map((r) => r.id));
      })
      .catch(() => {
        if (alive) setRoles([]);
      });
    return () => {
      alive = false;
    };
  }, [person.id]);

  const toggle = (id: number) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/team-roles/person/${person.id}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role_ids: selected }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Rollen konnten nicht gespeichert werden');
      toast.success('Rollen gespeichert');
      onSaved();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet isOpen onClose={() => !saving && onClose()} lockClose={saving} desktopCenter title={`Rollen für ${person.name}`}>
      <div className="space-y-4 pb-1">
        {roles === null ? (
          <p className="text-sm text-text-dim">Wird geladen …</p>
        ) : roles.length === 0 ? (
          <EmptyState
            compact
            icon={ShieldCheck}
            title="Noch keine Rollen"
            hint="Lege Rollen wie Trainer oder Schatzmeister unter Einstellungen → Verein an."
            action={
              <ButtonLink to="/einstellungen?tab=verein" variant="secondary" size="sm">
                Zu den Einstellungen
              </ButtonLink>
            }
          />
        ) : (
          <ul className="space-y-2">
            {roles.map((role) => {
              const active = selected.includes(role.id);
              return (
                <li key={role.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={active}
                    onClick={() => toggle(role.id)}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-md border px-3 text-left transition-colors ${
                      active ? 'border-accent bg-accent-muted' : 'border-border bg-surface-elevated hover:border-border-strong'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-xs border ${
                        active ? 'border-accent bg-accent text-accent-foreground' : 'border-border-strong text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{role.name}</span>
                    {role.can_finance && <Sticker tone="info">Kasse</Sticker>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Abbrechen
          </Button>
          <Button icon={Check} loading={saving} disabled={roles === null || roles.length === 0} onClick={() => void save()}>
            Speichern
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

interface MembersTabProps {
  members: Person[];
  loading: boolean;
  isAdmin: boolean;
  /** Aktionen für „Alle zu einer Aktion einladen“ (nur Admins). */
  aktionen: any[];
  onReload: () => void;
}

/** Reiter „Mitglieder“ auf /persons: A–Z-Liste mit Suche; Admins verwalten hier. */
export default function MembersTab({ members, loading, isAdmin, aktionen, onReload }: MembersTabProps) {
  const [showModal, setShowModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [selectedAktionId, setSelectedAktionId] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [editTarget, setEditTarget] = useState<Person | null>(null);
  const [roleTarget, setRoleTarget] = useState<Person | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [inviteAllTarget, setInviteAllTarget] = useState<Person | null>(null);
  const [inviteAllIncludePast, setInviteAllIncludePast] = useState(false);
  const [invitingAll, setInvitingAll] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [importing, setImporting] = useState(false);

  const handleCsvImport = async () => {
    if (!csvText.trim()) return toast.error("CSV Text fehlt");
    setImporting(true);
    try {
      const res = await fetch("/api/admin/persons/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: csvText })
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Import fehlgeschlagen"); }
      const data = await res.json();
      void toast.success(`${data.created} von ${data.total} Mitgliedern importiert`);
      setShowImport(false);
      setCsvText("");
      onReload();
    } catch (e: any) { toast.error(e.message); }
    finally { setImporting(false); }
  };

  const handleSave = async (data: { name: string; username: string; notes: string }) => {
    const url = editTarget ? `/api/admin/persons/${editTarget.id}` : "/api/admin/persons";
    const method = editTarget ? "PUT" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (res.status === 401 || res.status === 403) {
      toast.error("Keine Admin-Berechtigung");
      throw new Error("Keine Admin-Berechtigung");
    }
    if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Fehler"); }
    void toast.success(editTarget ? "Aktualisiert" : "Angelegt");
    setShowModal(false); setEditTarget(null);
    onReload();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const res = await fetch(`/api/admin/persons/${deleteId}`, { method: "DELETE" });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); setDeleteId(null); return; }
      void toast.success("Gelöscht");
    } catch (e) { console.warn('Delete failed:', e); }
    setDeleteId(null);
    onReload();
  };

  const handleInviteAllEvents = async () => {
    if (!inviteAllTarget) return;
    setInvitingAll(true);
    try {
      const res = await fetch(`/api/admin/persons/${inviteAllTarget.id}/invite-all-events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ include_past: inviteAllIncludePast }),
      });
      if (res.status === 401 || res.status === 403) {
        toast.error("Keine Admin-Berechtigung");
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Fehler");
      }
      const data = await res.json();
      if (data.count === 0 && data.total === 0) {
        toast("Keine zukünftigen Events vorhanden.");
      } else if (data.count === 0) {
        toast(`${inviteAllTarget.name} ist bereits zu allen ${data.total} Events eingeladen.`);
      } else {
        toast.success(
          `${data.count} Einladung${data.count === 1 ? "" : "en"} an ${inviteAllTarget.name} versendet${data.skipped > 0 ? ` (${data.skipped} übersprungen)` : ""}.`
        );
        if (data.no_profile) {
          toast(`${inviteAllTarget.name} hat noch kein Profil — sieht die Einladung erst nach Registrierung.`, { icon: "📩" });
        }
      }
      setInviteAllTarget(null);
      setInviteAllIncludePast(false);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setInvitingAll(false);
    }
  };

  const handleBulkInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAktionId) return toast.error("Bitte wähle eine Aktion aus");
    setIsInviting(true);
    try {
      const memberIds = members.map((m) => m.id);
      const res = await fetch(`/api/admin/events/${selectedAktionId}/invites/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ person_ids: memberIds }),
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Fehler"); }
      const data = await res.json();
      void toast.success(`${data.count} Mitglieder erfolgreich eingeladen!`);
      setShowBulkModal(false);
      setSelectedAktionId("");
    } catch (e: any) { toast.error(e.message); }
    finally { setIsInviting(false); }
  };

  const openEdit = (p: Person) => { setEditTarget(p); setShowModal(true); };
  const openNew = () => { setEditTarget(null); setShowModal(true); };

  const filtered = useMemo(() => members.filter((m) =>
    m.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (m.username && m.username.toLowerCase().includes(searchTerm.toLowerCase()))
  ), [members, searchTerm]);
  const closeInviteAll = () => { if (!invitingAll) { setInviteAllTarget(null); setInviteAllIncludePast(false); } };

  return (
    <div>
      <div className="mb-4 flex items-end gap-2">
        <Input
          aria-label="Mitglieder suchen"
          icon={Search}
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Name oder @benutzername …"
          wrapperClassName="min-w-0 flex-1"
        />
        {isAdmin && (
          <>
            <Button icon={Plus} onClick={openNew}>Neu</Button>
            <ActionMenu
              triggerLabel="Weitere Aktionen"
              triggerTitle="Weitere Aktionen"
              items={[
                { label: "Alle zu einer Aktion einladen", icon: CalendarPlus, disabled: members.length === 0, onClick: () => setShowBulkModal(true) },
                { label: "CSV importieren", icon: FileText, onClick: () => setShowImport(true) },
              ]}
            />
          </>
        )}
      </div>

      {loading ? (
        <ListSkeleton items={6} />
      ) : filtered.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Users}
            title={searchTerm ? "Keine Treffer" : "Noch keine Mitglieder"}
            hint={searchTerm ? `Niemand passt zu „${searchTerm}“.` : "Leg die ersten Mitglieder an."}
            action={
              searchTerm ? (
                <Button variant="secondary" size="sm" icon={X} onClick={() => setSearchTerm("")}>Suche zurücksetzen</Button>
              ) : isAdmin ? (
                <Button size="sm" icon={Plus} onClick={openNew}>Mitglied anlegen</Button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <MembersList
          members={filtered}
          onEdit={openEdit}
          onDelete={setDeleteId}
          onInviteAll={setInviteAllTarget}
          onRoles={setRoleTarget}
          isAdmin={isAdmin}
        />
      )}

      {roleTarget && (
        <RoleAssignSheet
          key={roleTarget.id}
          person={roleTarget}
          onClose={() => setRoleTarget(null)}
          onSaved={() => {
            setRoleTarget(null);
            onReload();
          }}
        />
      )}

      {showModal && (
        <PersonForm
          editingMember={editTarget}
          onClose={() => { setShowModal(false); setEditTarget(null); }}
          onSave={handleSave}
        />
      )}

      {/* Alle Mitglieder zu einer Aktion einladen */}
      <Sheet isOpen={showBulkModal} onClose={() => setShowBulkModal(false)} desktopCenter lockClose={isInviting} title="Alle einladen">
        <form onSubmit={handleBulkInvite} className="space-y-4 pb-1">
          <p className="text-sm text-text-muted">Wähle eine Aktion, um alle {members.length} Mitglieder einzuladen.</p>
          <Select id="bulk-invite-event" label="Aktion" required value={selectedAktionId} onChange={(e) => setSelectedAktionId(e.target.value)}>
            <option value="">Bitte wählen …</option>
            {aktionen.map((a: any) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </Select>
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setShowBulkModal(false)} disabled={isInviting}>Abbrechen</Button>
            <Button type="submit" icon={Send} loading={isInviting} disabled={!selectedAktionId}>Einladen</Button>
          </div>
        </form>
      </Sheet>

      {/* CSV-Import */}
      <Sheet isOpen={showImport} onClose={() => setShowImport(false)} desktopCenter lockClose={importing} title="Mitglieder importieren">
        <div className="space-y-4 pb-1">
          <p className="text-sm text-text-muted">
            CSV mit den Spalten <strong className="text-text">name</strong>, optional <strong className="text-text">username</strong> und <strong className="text-text">email</strong>. Erste Zeile = Kopfzeile.
          </p>
          <Textarea
            id="csv-import"
            label="CSV-Inhalt"
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={"name,username,email\nMax Mustermann,maxm,max@mail.de"}
            className="font-mono"
          />
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setShowImport(false)} disabled={importing}>Abbrechen</Button>
            <Button icon={FileText} loading={importing} disabled={!csvText.trim()} onClick={handleCsvImport}>Importieren</Button>
          </div>
        </div>
      </Sheet>

      {/* Zu allen Aktionen einladen */}
      <Sheet isOpen={!!inviteAllTarget} onClose={closeInviteAll} desktopCenter lockClose={invitingAll} title="Zu allen Aktionen einladen">
        {inviteAllTarget && (
          <div className="space-y-4 pb-1">
            <p className="text-[0.9375rem] leading-relaxed text-text-muted">
              <strong className="text-text">{inviteAllTarget.name}</strong> wird zu allen{inviteAllIncludePast ? " " : " kommenden "}
              Aktionen eingeladen. Bestehende Einladungen und Rückmeldungen bleiben unverändert.
            </p>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-border px-3">
              <input
                type="checkbox"
                checked={inviteAllIncludePast}
                onChange={(e) => setInviteAllIncludePast(e.target.checked)}
                disabled={invitingAll}
                className="h-5 w-5 accent-[var(--color-accent)]"
              />
              <span className="text-sm text-text">Auch vergangene Aktionen einbeziehen</span>
            </label>
            <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
              <Button variant="secondary" onClick={closeInviteAll} disabled={invitingAll}>Abbrechen</Button>
              <Button icon={Send} loading={invitingAll} onClick={handleInviteAllEvents}>Jetzt einladen</Button>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmModal
        isOpen={deleteId !== null}
        title="Mitglied löschen"
        message="Möchtest du dieses Mitglied wirklich löschen? Alle Einladungen werden ebenfalls gelöscht."
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
