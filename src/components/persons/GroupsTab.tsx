import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Check, FolderPlus, Plus, Search, Send, Settings, Trash2, UserMinus, UserPlus, Users, X } from "lucide-react";
import Panel from "../ui/Panel";
import Button from "../ui/Button";
import IconButton from "../ui/IconButton";
import Sheet from "../ui/Sheet";
import EmptyState from "../ui/EmptyState";
import ActionMenu from "../ui/ActionMenu";
import { Input, Select, Textarea } from "../ui/Field";
import ConfirmModal from "../ConfirmModal";
import Avatar from "../Avatar";
import type { GroupMember, Person, SupportPoint } from "./personTypes";

/**
 * Reiter „Stützpunkte“ auf /persons (nur Admins): Stützpunkte anlegen,
 * Mitglieder zuordnen und gemeinsam zu einer Aktion einladen.
 */
export default function GroupsTab({ members, aktionen }: { members: Person[]; aktionen: any[] }) {
  const [selectedAktionId, setSelectedAktionId] = useState("");
  const [groups, setGroups] = useState<SupportPoint[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [groupToDelete, setGroupToDelete] = useState<SupportPoint | null>(null);
  const [managingGroup, setManagingGroup] = useState<SupportPoint | null>(null);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupFormData, setGroupFormData] = useState({ name: "", description: "", color: "#3b82f6" });
  const [editGroupTarget, setEditGroupTarget] = useState<SupportPoint | null>(null);
  const [showGroupMembersModal, setShowGroupMembersModal] = useState(false);
  const [groupSearchTerm, setGroupSearchTerm] = useState("");
  const [selectedGroupForInvite, setSelectedGroupForInvite] = useState<string>("");
  const [showGroupInviteModal, setShowGroupInviteModal] = useState(false);
  const [invitingGroup, setInvitingGroup] = useState(false);
  const [updatingGroupMembers, setUpdatingGroupMembers] = useState(false);

  useEffect(() => { fetchGroups(); }, []);

  const fetchGroups = async () => {
    try {
      const res = await fetch("/api/admin/groups");
      if (res.status === 401 || res.status === 403) {
        console.warn("[Persons] Keine Admin-Berechtigung für /api/admin/groups");
        return;
      }
      if (res.ok) setGroups(await res.json());
    } catch (e) { console.warn('Fetch failed: /api/admin/groups', e); toast.error("Fehler beim Laden der Stützpunkte"); }
  };

  const fetchGroupMembers = async (groupId: number) => {
    try {
      const res = await fetch(`/api/admin/groups/${groupId}/members`);
      if (res.status === 401 || res.status === 403) return;
      if (res.ok) setGroupMembers(await res.json());
    } catch (e) { console.warn('Fetch failed: group members', e); }
  };

  const handleGroupSave = async (data: { name: string; description: string; color: string }) => {
    const url = editGroupTarget ? `/api/admin/groups/${editGroupTarget.id}` : "/api/admin/groups";
    const method = editGroupTarget ? "PUT" : "POST";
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
    void toast.success(editGroupTarget ? "Stützpunkt aktualisiert" : "Stützpunkt angelegt");
    setShowGroupModal(false); setEditGroupTarget(null); setGroupFormData({ name: "", description: "", color: "#3b82f6" });
    fetchGroups();
  };

  const handleGroupDelete = async () => {
    if (!groupToDelete) return;
    try {
      const res = await fetch(`/api/admin/groups/${groupToDelete.id}`, { method: "DELETE" });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Fehler"); }
      void toast.success("Stützpunkt gelöscht");
      setGroupToDelete(null);
      await fetchGroups();
    } catch (e: any) { console.warn('Support point delete failed:', e); toast.error(e.message || "Fehler beim Löschen"); }
  };

  const openGroupEdit = (g: SupportPoint) => { setEditGroupTarget(g); setGroupFormData({ name: g.name, description: g.description || "", color: g.color }); setShowGroupModal(true); };
  const openGroupNew = () => { setEditGroupTarget(null); setGroupFormData({ name: "", description: "", color: "#3b82f6" }); setShowGroupModal(true); };
  const openGroupMembers = (g: SupportPoint) => { setManagingGroup(g); setGroupSearchTerm(""); setSelectedMemberIds([]); setShowMemberDropdown(true); fetchGroupMembers(g.id); setShowGroupMembersModal(true); };
  const openGroupInvite = (g: SupportPoint) => { setSelectedGroupForInvite(String(g.id)); setShowGroupInviteModal(true); };

  const handleAddMembersToGroup = async () => {
    if (!managingGroup || selectedMemberIds.length === 0) return toast.error("Bitte wähle Mitglieder aus");
    setUpdatingGroupMembers(true);
    try {
      const res = await fetch(`/api/admin/groups/${managingGroup.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ person_ids: selectedMemberIds }),
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Fehler"); }
      const data = await res.json();
      if (data.added > 0) toast.success(`${data.added} Mitglied${data.added === 1 ? "" : "er"} hinzugefügt`);
      else toast("Die ausgewählten Mitglieder waren bereits zugeordnet.");
      setSelectedMemberIds([]);
      setGroupSearchTerm("");
      await Promise.all([fetchGroupMembers(managingGroup.id), fetchGroups()]);
    } catch (e: any) { toast.error(e.message); }
    finally { setUpdatingGroupMembers(false); }
  };

  // Search members for group assignment
  const [showMemberDropdown, setShowMemberDropdown] = useState(true);
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);

  // Computed available members (not already in group, not already selected)
  const availableMembers = members.filter(m =>
    !selectedMemberIds.includes(m.id) && !groupMembers.some(gm => gm.id === m.id)
  );

  const filteredMembers = groupSearchTerm.trim().length >= 1
    ? availableMembers.filter(m =>
        m.name.toLowerCase().includes(groupSearchTerm.toLowerCase()) ||
        (m.username && m.username.toLowerCase().includes(groupSearchTerm.toLowerCase()))
      )
    : availableMembers;

  const selectMember = (member: Person) => {
    setSelectedMemberIds(prev => [...prev, member.id]);
    setGroupSearchTerm("");
    setShowMemberDropdown(false);
    // Re-open dropdown after a tick so user can add multiple quickly
    setTimeout(() => setShowMemberDropdown(true), 0);
  };

  const removeSelectedMember = (id: number) => {
    setSelectedMemberIds(prev => prev.filter(mid => mid !== id));
  };

  const handleRemoveMemberFromGroup = async (personId: number) => {
    if (!managingGroup) return;
    setUpdatingGroupMembers(true);
    try {
      const res = await fetch(`/api/admin/groups/${managingGroup.id}/members/${personId}`, { method: "DELETE" });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Fehler"); }
      void toast.success("Mitglied aus Stützpunkt entfernt");
      await Promise.all([fetchGroupMembers(managingGroup.id), fetchGroups()]);
    } catch (e: any) { toast.error(e.message || "Fehler beim Entfernen"); }
    finally { setUpdatingGroupMembers(false); }
  };

  const handleInviteGroupToEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupForInvite || !selectedAktionId) return toast.error("Stützpunkt und Event wählen");
    setInvitingGroup(true);
    try {
      const res = await fetch(`/api/admin/events/${selectedAktionId}/invites/group/${selectedGroupForInvite}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (res.status === 401 || res.status === 403) { toast.error("Keine Admin-Berechtigung"); return; }
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || "Fehler"); }
      const data = await res.json();
      if (data.total === 0) {
        toast("Der Stützpunkt hat keine Mitglieder.");
      } else if (data.count === 0) {
        toast("Alle Mitglieder dieses Stützpunkts sind bereits eingeladen.");
      } else {
        toast.success(`${data.count} Mitglieder des Stützpunkts eingeladen${data.no_profile_names?.length ? ` (${data.no_profile_names.length} ohne Profil)` : ""}`);
      }
      setShowGroupInviteModal(false);
      setSelectedGroupForInvite("");
      setSelectedAktionId("");
    } catch (e: any) { toast.error(e.message); }
    finally { setInvitingGroup(false); }
  };

  const closeGroupForm = () => { setShowGroupModal(false); setEditGroupTarget(null); setGroupFormData({ name: "", description: "", color: "#3b82f6" }); };
  const closeGroupMembers = () => { setShowGroupMembersModal(false); setManagingGroup(null); setGroupSearchTerm(""); setSelectedMemberIds([]); setShowMemberDropdown(true); };
  const closeGroupInvite = () => { setShowGroupInviteModal(false); setSelectedGroupForInvite(""); setSelectedAktionId(""); };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-text-muted">{groups.length} Stützpunkt{groups.length === 1 ? "" : "e"}</p>
        <Button size="sm" icon={FolderPlus} onClick={openGroupNew}>Neu</Button>
      </div>

      {groups.length === 0 ? (
        <Panel>
          <EmptyState
            icon={FolderPlus}
            title="Noch keine Stützpunkte"
            hint="Stützpunkte bündeln Mitglieder, z. B. nach Ort – und lassen sich gemeinsam einladen."
            action={<Button size="sm" icon={FolderPlus} onClick={openGroupNew}>Stützpunkt anlegen</Button>}
          />
        </Panel>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-muted">
          {groups.map((group) => (
            <li key={group.id} className="flex items-center gap-3 py-2 pl-4 pr-2">
              <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: group.color }} aria-hidden="true" />
              <button type="button" onClick={() => openGroupMembers(group)} className="flex min-h-12 min-w-0 flex-1 flex-col justify-center text-left">
                <span className="truncate text-[0.9375rem] font-semibold text-text">{group.name}</span>
                <span className="truncate text-sm text-text-dim">
                  {group.member_count || 0} Mitglied{group.member_count === 1 ? "" : "er"}
                  {group.description && ` · ${group.description}`}
                </span>
              </button>
              <ActionMenu
                triggerLabel={`Aktionen für ${group.name}`}
                triggerTitle="Aktionen"
                items={[
                  { label: "Mitglieder verwalten", icon: Users, onClick: () => openGroupMembers(group) },
                  { label: "Zu einer Aktion einladen", icon: Send, onClick: () => openGroupInvite(group) },
                  { label: "Bearbeiten", icon: Settings, onClick: () => openGroupEdit(group) },
                  { label: "Löschen", icon: Trash2, danger: true, onClick: () => setGroupToDelete(group) },
                ]}
              />
            </li>
          ))}
        </ul>
      )}

      {/* Stützpunkt anlegen/bearbeiten */}
      <Sheet isOpen={showGroupModal} onClose={closeGroupForm} desktopCenter title={editGroupTarget ? "Stützpunkt bearbeiten" : "Neuer Stützpunkt"}>
        <form onSubmit={(e) => { e.preventDefault(); handleGroupSave(groupFormData); }} className="space-y-4 pb-1">
          <Input
            id="group-name"
            label="Name"
            required
            autoFocus
            value={groupFormData.name}
            onChange={(e) => setGroupFormData({ ...groupFormData, name: e.target.value })}
            placeholder="z. B. Berlin, München, Stammtisch"
          />
          <Textarea
            id="group-description"
            label="Beschreibung (optional)"
            rows={2}
            value={groupFormData.description}
            onChange={(e) => setGroupFormData({ ...groupFormData, description: e.target.value })}
          />
          <fieldset>
            <legend className="bc-label bc-label--plain mb-2">Farbe</legend>
            <div className="flex flex-wrap gap-2">
              {["#3b82f6", "#ef4444", "#22c55e", "#f59e0b", "#a855f7", "#ec4899", "#06b6d4", "#84cc16"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setGroupFormData({ ...groupFormData, color: c })}
                  aria-label={`Farbe ${c}`}
                  aria-pressed={groupFormData.color === c}
                  className={`flex h-11 w-11 items-center justify-center rounded-md border-2 transition-transform ${groupFormData.color === c ? "scale-105 border-text" : "border-transparent"}`}
                  style={{ backgroundColor: c }}
                >
                  {groupFormData.color === c && <Check className="h-5 w-5 text-white drop-shadow" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={closeGroupForm}>Abbrechen</Button>
            <Button type="submit" icon={Check}>{editGroupTarget ? "Speichern" : "Anlegen"}</Button>
          </div>
        </form>
      </Sheet>

      {/* Stützpunkt: Mitglieder verwalten */}
      <Sheet isOpen={showGroupMembersModal && !!managingGroup} onClose={closeGroupMembers} desktopCenter title={managingGroup ? `Stützpunkt ${managingGroup.name}` : ""}>
        <div className="space-y-4 pb-1">
          <div>
            <Input
              id="group-member-search"
              label="Mitglieder hinzufügen"
              icon={Search}
              value={groupSearchTerm}
              onChange={(e) => setGroupSearchTerm(e.target.value)}
              onFocus={() => setShowMemberDropdown(true)}
              placeholder="Name suchen …"
            />
            {selectedMemberIds.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedMemberIds.map((mid) => {
                  const m = members.find((x) => x.id === mid);
                  return m ? (
                    <button
                      key={mid}
                      type="button"
                      onClick={() => removeSelectedMember(mid)}
                      aria-label={`${m.name} wieder entfernen`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-sm border border-accent/45 bg-accent/12 px-2 text-xs font-semibold text-accent"
                    >
                      {m.name} <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null;
                })}
              </div>
            )}
            {showMemberDropdown && (
              filteredMembers.length > 0 ? (
                <ul className="mt-2 max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border">
                  {filteredMembers.map((member) => (
                    <li key={member.id}>
                      <button type="button" onClick={() => selectMember(member)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-elevated">
                        <Avatar name={member.name} avatarUrl={member.avatar_url} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text">{member.name}</span>
                          {member.username && <span className="block truncate text-xs text-text-dim">@{member.username}</span>}
                        </span>
                        <Plus className="h-4 w-4 text-accent" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-text-dim">
                  {groupSearchTerm.trim().length >= 1 ? "Keine passenden Mitglieder gefunden." : "Alle Mitglieder sind bereits im Stützpunkt."}
                </p>
              )
            )}
            <Button
              block
              className="mt-3"
              icon={UserPlus}
              loading={updatingGroupMembers}
              disabled={selectedMemberIds.length === 0}
              onClick={handleAddMembersToGroup}
            >
              {selectedMemberIds.length || "Keine"} hinzufügen
            </Button>
          </div>

          <div className="border-t border-border pt-4">
            <p className="bc-label bc-label--plain mb-2">Im Stützpunkt · {groupMembers.length}</p>
            {groupMembers.length === 0 ? (
              <p className="py-6 text-center text-sm text-text-dim">Noch keine Mitglieder.</p>
            ) : (
              <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                {groupMembers.map((member) => (
                  <li key={member.id} className="flex items-center gap-3 py-2">
                    <Avatar name={member.name} avatarUrl={member.avatar_url} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-text">{member.name}</span>
                      {member.username && <span className="block truncate text-xs text-text-dim">@{member.username}</span>}
                    </span>
                    <IconButton
                      icon={UserMinus}
                      label={`${member.name} aus dem Stützpunkt entfernen`}
                      variant="danger"
                      disabled={updatingGroupMembers}
                      onClick={() => handleRemoveMemberFromGroup(member.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Sheet>

      {/* Stützpunkt zu einer Aktion einladen */}
      <Sheet isOpen={showGroupInviteModal} onClose={closeGroupInvite} desktopCenter lockClose={invitingGroup} title="Stützpunkt einladen">
        <form onSubmit={handleInviteGroupToEvent} className="space-y-4 pb-1">
          <p className="text-sm text-text-muted">Wähle eine Aktion, um alle Mitglieder des Stützpunkts einzuladen.</p>
          <Select id="group-invite-event" label="Aktion" required value={selectedAktionId} onChange={(e) => setSelectedAktionId(e.target.value)}>
            <option value="">Bitte wählen …</option>
            {aktionen.map((a: any) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </Select>
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={closeGroupInvite} disabled={invitingGroup}>Abbrechen</Button>
            <Button type="submit" icon={Send} loading={invitingGroup} disabled={!selectedAktionId}>Einladen</Button>
          </div>
        </form>
      </Sheet>

      {/* Group Delete Confirm */}
      <ConfirmModal
        isOpen={groupToDelete !== null}
        title="Stützpunkt löschen"
        message={`Möchtest du den Stützpunkt "${groupToDelete?.name}" wirklich löschen? Die Zuordnungen werden entfernt; bestehende Event-Einladungen bleiben erhalten.`}
        onConfirm={handleGroupDelete}
        onCancel={() => setGroupToDelete(null)}
      />
    </div>
  );
}
