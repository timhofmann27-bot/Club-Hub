import React, { useCallback, useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { FolderPlus, UserPlus, Users } from "lucide-react";
import toast from "react-hot-toast";
import PageHeader from "../components/ui/PageHeader";
import Tabs from "../components/ui/Tabs";
import { useIsAdmin } from "../contexts/AuthContext";
import MembersTab from "../components/persons/MembersTab";
import GroupsTab from "../components/persons/GroupsTab";
import JoinRequestsPanel, { type JoinRequest } from "../components/persons/JoinRequestsPanel";
import RequestsTab from "../components/persons/RequestsTab";
import type { Person } from "../components/persons/personTypes";

type PersonsTab = "mitglieder" | "stuetzpunkte" | "anfragen";

/**
 * /persons – Mitglieder für alle, für Admins zusätzlich die Reiter
 * Stützpunkte und Anfragen. Der Reiter steht in der URL (`?tab=`), damit
 * Benachrichtigungen direkt dorthin verlinken (z. B. auf Beitrittsanfragen).
 * „Anfragen“ erscheint nur, solange es welche gibt; darunter stehen noch
 * gespeicherte Zugangsanfragen aus der Zeit vor den Einladungs-Links.
 */
export default function Persons() {
  const isAdmin = useIsAdmin();
  const [searchParams, setSearchParams] = useSearchParams();
  const [members, setMembers] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [aktionen, setAktionen] = useState<any[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [hasOldRequests, setHasOldRequests] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);

  const requested = searchParams.get("tab");
  const tab: PersonsTab = isAdmin && (requested === "stuetzpunkte" || requested === "anfragen") ? requested : "mitglieder";
  const setTab = (next: PersonsTab) => setSearchParams(next === "mitglieder" ? {} : { tab: next }, { replace: true });

  const fetchMembers = useCallback(async () => {
    setLoading(true);
    try {
      const url = isAdmin ? "/api/admin/persons" : "/api/public/members";
      const res = await fetch(url);
      if (res.status === 401 || res.status === 403) {
        console.warn(`[Persons] ${res.status} for ${url}`);
        toast.error("Keine Admin-Berechtigung");
        setMembers([]);
        return;
      }
      setMembers(res.ok ? await res.json() : []);
    } catch (e) {
      console.warn("Fetch failed: persons list", e);
      toast.error("Fehler beim Laden");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  const fetchJoinRequests = useCallback(() => {
    fetch("/api/admin/join-requests")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setJoinRequests(Array.isArray(d) ? d : []))
      .catch((e) => console.warn("Fetch failed: /api/admin/join-requests", e));
  }, []);

  useEffect(() => {
    fetchMembers();
    if (!isAdmin) return;
    fetchJoinRequests();
    fetch("/api/admin/events")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setAktionen(Array.isArray(d) ? d : []))
      .catch((e) => console.warn("Fetch failed: /api/admin/events", e));
    fetch("/api/admin/registration-requests")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        const requests: any[] = Array.isArray(d) ? d : [];
        setHasOldRequests(requests.length > 0);
        setPendingRequestsCount(requests.filter((r) => !r.status || r.status === "pending").length);
      })
      .catch((e) => console.warn("Fetch failed: /api/admin/registration-requests", e));
  }, [isAdmin, fetchMembers, fetchJoinRequests]);

  // Alter Link ?ansicht=stuetzpunkte → neuer Reiter.
  if (searchParams.get("ansicht") === "stuetzpunkte") return <Navigate to="/persons?tab=stuetzpunkte" replace />;

  const tabs = [
    { id: "mitglieder", label: "Mitglieder", icon: Users },
    { id: "stuetzpunkte", label: "Stützpunkte", icon: FolderPlus },
    ...(joinRequests.length > 0 || hasOldRequests || tab === "anfragen" ? [{ id: "anfragen", label: "Anfragen", icon: UserPlus, count: joinRequests.length + pendingRequestsCount }] : []),
  ];

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        eyebrow={isAdmin ? "Verwaltung" : "Community"}
        title="Mitglieder"
        subtitle={`${members.length} Personen`}
        className="mb-3"
      />

      {isAdmin && (
        <div className="sticky top-[var(--app-header-h)] z-30 -mx-[var(--page-gutter)] mb-4 bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
          <Tabs items={tabs} value={tab} onChange={(v) => setTab(v as PersonsTab)} label="Bereiche der Mitgliederverwaltung" idPrefix="persons" fill swipeable />
        </div>
      )}

      {tab === "mitglieder" && (
        <MembersTab members={members} loading={loading} isAdmin={isAdmin} aktionen={aktionen} onReload={fetchMembers} />
      )}
      {tab === "stuetzpunkte" && <GroupsTab members={members} aktionen={aktionen} />}
      {tab === "anfragen" && (
        <div className="space-y-6">
          <JoinRequestsPanel requests={joinRequests} onChange={() => { fetchJoinRequests(); fetchMembers(); }} />
          {hasOldRequests && <RequestsTab onPendingCount={setPendingRequestsCount} />}
        </div>
      )}
    </div>
  );
}
