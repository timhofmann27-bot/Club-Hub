import React, { useState, useEffect, useMemo } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Users, CheckCircle, XCircle, HelpCircle, Clock,
  Trash2, Plus, Calendar, Send, TrainFront, Download, Hourglass,
  UserPlus, BarChart2, ClipboardList, MessageSquare, Edit2, QrCode, Car, Camera,
  Compass, Loader2, Search, X, BellRing, UserX,
  Pencil,
} from "lucide-react";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import { de } from "date-fns/locale";
import toast from "react-hot-toast";
import MapComponent from "../components/MapComponent";
import Avatar from "../components/Avatar";
import TransitPlanner from "../components/TransitPlanner";
import RouteEmbed from "../components/RouteEmbed";
import { generateVCalendar } from "../lib/calendar";
import { fetchWeather, formatDayLabel, WeatherData } from "../lib/weather";
import { HeatWarning } from "../components/event-details/HeatWarning";
import { downloadCSV, formatInviteesForCSV } from "../lib/export";
import EventPolls from "../components/event-details/EventPolls";
import EventDetailsModals from "../components/event-details/EventDetailsModals";
import { DetailSkeleton } from "../components/ui/Skeleton";
import { compressImage } from "../lib/imageUtils";
import { uploadPhoto } from "../lib/offlinePhotos.ts";
import ConfirmModal from "../components/ConfirmModal";
import PhotoLightbox from "../components/event-details/PhotoLightbox.tsx";
import MemberEventHero from "../components/event-details/MemberEventHero";
import MemberEventTabs from "../components/event-details/MemberEventTabs";
import Panel from "../components/ui/Panel";
import Sticker from "../components/ui/Sticker";
import Button, { ButtonLink, buttonClasses } from "../components/ui/Button";
import IconButton from "../components/ui/IconButton";
import Sheet from "../components/ui/Sheet";
import Tabs from "../components/ui/Tabs";
import Scoreboard from "../components/ui/Scoreboard";
import EmptyState from "../components/ui/EmptyState";
import { Input, Select } from "../components/ui/Field";
import { rsvpMeta } from "../lib/rsvpStatus";
import ActionMenu from "../components/ui/ActionMenu";
import GuestLinkPanel from "../components/event-details/GuestLinkPanel";
import EventFeedbackPanel from "../components/admin/EventFeedbackPanel";
import MerchPickupsPanel from "../components/admin/MerchPickupsPanel";
import EventFormSheet from "../components/admin/EventFormSheet";

interface SupportPoint {
  id: number;
  name: string;
  description?: string | null;
  color: string;
  member_count: number;
}

type InviteMode = "single" | "all" | "supportPoints";

export default function EventDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  if (!id) return <div className="p-8 text-center text-text-dim">Event nicht gefunden</div>;

  const [aktion, setAktion] = useState<any>(null);
  // „Aktion bearbeiten“ direkt hier (auch per ?bearbeiten=1 aus alten Links).
  const [searchParams, setSearchParams] = useSearchParams();
  const [editOpen, setEditOpen] = useState(false);
  useEffect(() => {
    if (searchParams.get("bearbeiten") !== "1") return;
    setEditOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("bearbeiten");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const reloadAktion = () =>
    fetch(`/api/admin/events/${id}`).then((r) => (r.ok ? r.json() : null)).then((a) => { if (a) setAktion(a); }).catch(() => {});
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [invites, setInvites] = useState<any[]>([]);
  const [persons, setPersons] = useState<any[]>([]);
  const [supportPoints, setSupportPoints] = useState<SupportPoint[]>([]);
  const [recentResponses, setRecentResponses] = useState<any[]>([]);
  const [showTransit, setShowTransit] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [filter, setFilter] = useState("all");

  // --- Invitees ---
  const [deleteInviteeId, setDeleteInviteeId] = useState<number | null>(null);
  const [editingInvitee, setEditingInvitee] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ status: "", comment: "", guests: 0 });
  const [isAddingParticipant, setIsAddingParticipant] = useState(false);
  const [inviteMode, setInviteMode] = useState<InviteMode>("single");
  const [selectedPersonId, setSelectedPersonId] = useState("");
  const [selectedPersonIds, setSelectedPersonIds] = useState<number[]>([]);
  const [selectedSupportPointIds, setSelectedSupportPointIds] = useState<number[]>([]);
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);

  // --- Polls ---
  const [polls, setPolls] = useState<any[]>([]);

  // --- Planung ---
  const [invitationSteps, setInvitationSteps] = useState<any[]>([]);
  const [checklist, setChecklist] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState("");

  // --- Modals (Planung) ---
  const [showStepModal, setShowStepModal] = useState(false);
  const [showChecklistModal, setShowChecklistModal] = useState(false);

  // --- Check-in ---
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  /** Token und Team als Teil der Check-in-Adresse. */
  const [checkinQuery, setCheckinQuery] = useState("");
  const [checkedInList, setCheckedInList] = useState<any[]>([]);
  const [checkinSearch, setCheckinSearch] = useState("");

  // --- Mitfahrzentrale / Car-pooling ---
  const [carpools, setCarpools] = useState<any[]>([]);
  const [loadingCarpools, setLoadingCarpools] = useState(false);

  // --- Fotos ---
  const [photos, setPhotos] = useState<any[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<any | null>(null);
  const [photoToDelete, setPhotoToDelete] = useState<number | null>(null);
  const [carpoolToDelete, setCarpoolToDelete] = useState<number | null>(null);

  useEffect(() => {
    if (!showCheckinModal) return;
    let ctrl: AbortController | null = null;
    const timer = setInterval(() => {
      ctrl = new AbortController();
      fetch(`/api/admin/events/${id}/checked-in-list`, { signal: ctrl.signal })
        .then(r => r.ok ? r.json() : [])
        .then(setCheckedInList)
        .catch((e) => { if (e?.name !== 'AbortError') return; });
    }, 4000);
    return () => {
      clearInterval(timer);
      // Letzten laufenden Fetch abbrechen, damit keine stale Updates landen
      if (ctrl) ctrl.abort();
    };
  }, [showCheckinModal, id]);
  const [editingStep, setEditingStep] = useState<any | null>(null);
  const [stepForm, setStepForm] = useState({ name: "", message: "", scheduled_at: "" });
  const [checklistForm, setChecklistForm] = useState({ item_name: "", notes: "", quantity: 1 });

  // ---- poll actions (delegated to EventPolls) ----
  const loadPolls = async () => {
    try {
      const res = await fetch(`/api/admin/events/${id}/polls`);
      if (res.ok) setPolls(await res.json());
    } catch {}
  };

  const handlePollVote = async (pollId: number, optionId: number) => {
    const res = await fetch(`/api/admin/events/${id}/polls/${pollId}/vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ option_id: optionId }),
    });
    if (res.ok) { toast.success("Abgestimmt"); loadPolls(); }
    else { const err = await res.json().catch(() => ({})); toast.error(err.error || "Fehler beim Abstimmen"); }
  };

  const handlePollUnvote = async (pollId: number) => {
    const res = await fetch(`/api/admin/events/${id}/polls/${pollId}/vote`, { method: "DELETE" });
    if (res.ok) { toast.success("Stimme zurückgenommen"); loadPolls(); }
    else toast.error("Fehler beim Zurücknehmen");
  };

  const handleCreatePoll = async (question: string, options: string[]): Promise<boolean> => {
    const res = await fetch(`/api/admin/events/${id}/polls`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, options }),
    });
    return res.ok;
  };

  const loadCarpools = async () => {
    setLoadingCarpools(true);
    try {
      const res = await fetch(`/api/public/events/${id}/carpools`);
      if (res.ok) setCarpools(await res.json());
    } catch {}
    setLoadingCarpools(false);
  };

  const loadPhotos = async () => {
    setLoadingPhotos(true);
    try {
      const res = await fetch(`/api/public/events/${id}/photos`);
      if (res.ok) setPhotos(await res.json());
    } catch {}
    setLoadingPhotos(false);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingPhoto(true);
    const toastId = toast.loading("Bild wird komprimiert und hochgeladen...");
    
    try {
      const compressedBlob = await compressImage(file);
      if (compressedBlob.size > 1024 * 500) {
        throw new Error("Das Bild ist zu groß (max. 500KB nach Kompression).");
      }

      const result = await uploadPhoto(Number(id), compressedBlob);
      if (result.status === 'ok') {
        toast.success("Foto hochgeladen! 📸", { id: toastId });
        loadPhotos();
      } else if (result.status === 'queued') {
        toast.success("Offline — Foto wird nachgereicht 📡", { id: toastId });
      } else {
        throw new Error(result.error);
      }
    } catch (err: any) {
      toast.error(err.message || "Fehler beim Upload", { id: toastId });
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleDeletePhoto = (photoId: number) => {
    setPhotoToDelete(photoId);
  };

  const confirmDeletePhoto = async () => {
    if (photoToDelete === null) return;
    try {
      const res = await fetch(`/api/public/events/${id}/photos/${photoToDelete}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error();
      toast.success("Foto gelöscht");
      loadPhotos();
    } catch {
      toast.error("Löschen fehlgeschlagen");
    } finally {
      setPhotoToDelete(null);
    }
  };

  const confirmDeleteCarpool = async () => {
    if (carpoolToDelete === null) return;
    try {
      await fetch(`/api/public/events/${id}/carpools/${carpoolToDelete}`, { method: "DELETE" });
      toast.success("Fahrt gelöscht (Admin-Override)");
      loadCarpools();
    } catch {
      toast.error("Fahrt konnte nicht gelöscht werden");
    } finally {
      setCarpoolToDelete(null);
    }
  };

  // ---- planung actions (delegated to EventDetailsModals) ----
  const loadPlanung = async () => {
    try {
      const [steps, chk, msgs] = await Promise.all([
        fetch(`/api/admin/events/${id}/invitation-steps`).then((r) => (r.ok ? r.json() : [])),
        fetch(`/api/admin/events/${id}/checklist`).then((r) => (r.ok ? r.json() : [])),
        fetch(`/api/admin/events/${id}/messages`).then((r) => (r.ok ? r.json() : [])),
      ]);
      setInvitationSteps(steps);
      setChecklist(chk);
      setMessages(msgs);
    } catch {}
  };

  const handleCreateStep = async () => {
    if (!stepForm.name.trim()) { void toast.error("Name fehlt"); return; }
    try {
      const res = await fetch(`/api/admin/events/${id}/invitation-steps`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stepForm),
      });
      if (res.ok) { void toast.success("Schritt erstellt"); setShowStepModal(false); loadPlanung(); }
      else void toast.error("Fehler");
    } catch { void toast.error("Verbindungsfehler"); }
  };

  const handleEditStep = async () => {
    if (!editingStep || !stepForm.name.trim()) { void toast.error("Name fehlt"); return; }
    try {
      const res = await fetch(`/api/admin/events/${id}/invitation-steps/${editingStep.id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stepForm),
      });
      if (res.ok) { void toast.success("Gespeichert"); setShowStepModal(false); setEditingStep(null); loadPlanung(); }
      else void toast.error("Fehler");
    } catch { void toast.error("Verbindungsfehler"); }
  };

  const handleDeleteStep = async (stepId: number) => {
    await fetch(`/api/admin/events/${id}/invitation-steps/${stepId}`, { method: "DELETE" });
    loadPlanung();
  };

  const handleTriggerStep = async (stepId: number) => {
    try {
      const res = await fetch(`/api/admin/events/${id}/invitation-steps/${stepId}/trigger`, { method: "POST" });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.success(typeof data.notified === "number" ? `An ${data.notified} ${data.notified === 1 ? "Person" : "Personen"} gesendet` : "Gesendet");
        loadPlanung();
      }
      else toast.error("Fehler beim Senden");
    } catch { toast.error("Verbindungsfehler"); }
  };

  const handleCreateChecklistItem = async () => {
    if (!checklistForm.item_name.trim()) { void toast.error("Name fehlt"); return; }
    try {
      const res = await fetch(`/api/admin/events/${id}/checklist`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(checklistForm),
      });
      if (res.ok) {
        void toast.success("Hinzugefügt");
        setShowChecklistModal(false);
        setChecklistForm({ item_name: "", notes: "", quantity: 1 });
        loadPlanung();
      } else void toast.error("Fehler");
    } catch { void toast.error("Verbindungsfehler"); }
  };

  const handleDeleteChecklistItem = async (itemId: number) => {
    await fetch(`/api/admin/events/${id}/checklist/${itemId}`, { method: "DELETE" });
    loadPlanung();
  };

  const handlePostMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim()) return;
    try {
      const res = await fetch(`/api/admin/events/${id}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: newMessage.trim() }),
      });
      if (res.ok) { setNewMessage(""); loadPlanung(); }
      else toast.error("Fehler");
    } catch { toast.error("Verbindungsfehler"); }
  };

  const handleDeleteMessage = async (msgId: number) => {
    await fetch(`/api/admin/events/${id}/messages/${msgId}`, { method: "DELETE" });
    loadPlanung();
  };

  // ---- initial data load ----
  useEffect(() => {
    // Helper: bei 401/403 nicht still verschlucken
    // WICHTIG: .catch MUSS fallback returnen, sonst wird setState(undefined) aufgerufen
    // und führt zu .length-Crashes beim nächsten Render
    const safeFetch = (url: string, fallback: any) =>
      fetch(url).then((r) => {
        if (r.status === 401 || r.status === 403) {
          console.warn(`[EventDetailsAdmin] ${r.status} for ${url}`);
          toast.error("Keine Admin-Berechtigung");
          return fallback;
        }
        if (!r.ok) {
          console.warn(`[EventDetailsAdmin] HTTP ${r.status} for ${url}`);
          return fallback;
        }
        return r.json().catch(() => fallback);
      }).catch((e) => {
        console.warn(`Fetch failed: ${url}`, e);
        return fallback;
      });

    Promise.all([
      safeFetch(`/api/admin/events/${id}`, null).then(setAktion),
      safeFetch(`/api/admin/events/${id}/invites`, []).then(setInvites),
      safeFetch("/api/admin/persons", []).then(setPersons),
      safeFetch("/api/admin/groups", []).then(setSupportPoints),
      safeFetch("/api/admin/recent-responses", []).then(setRecentResponses),
      loadPolls(),
      loadPlanung(),
      loadCarpools(),
      loadPhotos(),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (aktion?.location) fetchWeather(aktion.location, aktion.date).then(setWeather).catch(() => {});
  }, [aktion?.location, aktion?.date]);

  // ---- invitee actions ----
  const resetInviteSelection = () => {
    setInviteMode("single");
    setSelectedPersonId("");
    setSelectedPersonIds([]);
    setSelectedSupportPointIds([]);
  };

  const refreshInvites = async () => {
    setInvites(await fetch(`/api/admin/events/${id}/invites`).then((r) => r.ok ? r.json() : []));
  };

  const handleDeleteInvitee = async () => {
    if (!deleteInviteeId) return;
    await fetch(`/api/admin/events/${id}/invites/${deleteInviteeId}`, { method: "DELETE" });
    void toast.success("Entfernt");
    setDeleteInviteeId(null);
    setInvites(await fetch(`/api/admin/events/${id}/invites`).then((r) => r.ok ? r.json() : []));
  };

  const handleEditInvitee = async () => {
    if (!editingInvitee) return;
    const res = await fetch(`/api/admin/events/${id}/invites/${editingInvitee.id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: editForm.status, comment: editForm.comment, guests_count: editForm.guests }),
    });
    if (res.ok) {
      void toast.success("Gespeichert");
      setEditingInvitee(null);
      setInvites(await fetch(`/api/admin/events/${id}/invites`).then((r) => r.ok ? r.json() : []));
    } else void toast.error("Fehler beim Speichern");
  };

  const handleAddParticipant = async () => {
    if (!selectedPersonId) return;
    setIsSubmittingInvite(true);
    try {
      const res = await fetch(`/api/admin/events/${id}/invites`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ person_id: Number(selectedPersonId) }),
      });

      const data = await res.json();
      if (res.ok) {
        toast.success("Hinzugefügt");
        resetInviteSelection();
        setIsAddingParticipant(false);
      } else if (data.error?.includes("bereits eingeladen")) {
        toast.error("Person ist bereits eingeladen");
      } else {
        toast.error(data.error || "Fehler");
      }
      await refreshInvites();
    } catch {
      toast.error("Verbindungsfehler beim Hinzufügen");
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleBulkInvite = async () => {
    if (selectedPersonIds.length === 0) return;
    setIsSubmittingInvite(true);
    try {
      const res = await fetch(`/api/admin/events/${id}/invites/bulk`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ person_ids: selectedPersonIds }),
      });

      const data = await res.json();
      if (res.ok) {
        const skippedNames: string[] = data.skipped_without_profile ?? [];
        toast.success(`${data.count} Teilnehmer eingeladen${skippedNames.length ? ` – ohne App-Profil übersprungen: ${skippedNames.join(", ")}` : ""}`, { duration: skippedNames.length ? 6000 : 3000 });
        resetInviteSelection();
        setIsAddingParticipant(false);
      } else {
        toast.error(data.error || "Fehler beim Einladen");
      }
      await refreshInvites();
    } catch {
      toast.error("Verbindungsfehler beim Einladen");
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleSupportPointInvite = async () => {
    if (selectedSupportPointIds.length === 0) return;
    setIsSubmittingInvite(true);
    try {
      const res = await fetch(`/api/admin/events/${id}/invites/groups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ group_ids: selectedSupportPointIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || "Stützpunkte konnten nicht eingeladen werden");
        return;
      }

      if (data.total === 0) {
        toast("Die ausgewählten Stützpunkte haben keine Mitglieder.", { icon: "ℹ️" });
      } else if (data.count === 0) {
        toast("Alle Mitglieder der ausgewählten Stützpunkte sind bereits eingeladen.", { icon: "✅" });
      } else {
        toast.success(`${data.count} Teilnehmer eingeladen${data.skipped ? `, ${data.skipped} bereits vorhanden` : ""}${data.no_profile_names?.length ? ` – ohne App-Profil übersprungen: ${data.no_profile_names.join(", ")}` : ""}`, { duration: data.no_profile_names?.length ? 6000 : 3000 });
      }
      resetInviteSelection();
      setIsAddingParticipant(false);
      await refreshInvites();
    } catch {
      toast.error("Verbindungsfehler beim Einladen");
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleStartCheckin = async () => {
    try {
      const res = await fetch(`/api/admin/events/${id}/checkin-qr`);
      if (res.ok) {
        const data = await res.json();
        setCheckinQuery(new URLSearchParams({ token: data.token, team: data.team }).toString());
        // Also fetch initial list of checked-in persons
        const listRes = await fetch(`/api/admin/events/${id}/checked-in-list`);
        if (listRes.ok) {
          setCheckedInList(await listRes.json());
        }
        setShowCheckinModal(true);
      } else {
        toast.error("Fehler beim Laden des QR-Codes");
      }
    } catch {
      toast.error("Verbindungsfehler");
    }
  };

  const toggleManualCheckin = async (personId: number, currentCheckedIn: number) => {
    try {
      const res = await fetch(`/api/admin/events/${id}/checkin/manual`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personId, checkedIn: currentCheckedIn === 1 ? false : true }),
      });
      if (res.ok) {
        toast.success(currentCheckedIn !== 1 ? "Eingecheckt" : "Check-in aufgehoben");
        // Refresh list
        const listRes = await fetch(`/api/admin/events/${id}/checked-in-list`);
        if (listRes.ok) {
          setCheckedInList(await listRes.json());
        }
      } else {
        toast.error("Fehler beim manuellen Check-in");
      }
    } catch {
      toast.error("Verbindungsfehler");
    }
  };

  // Defensive Guards: falls safeFetch undefined reinschickt, fallback auf []
  const safeInvites = Array.isArray(invites) ? invites : [];
  const safeSupportPoints = Array.isArray(supportPoints) ? supportPoints : [];
  const safePolls = Array.isArray(polls) ? polls : [];
  const safeCarpools = Array.isArray(carpools) ? carpools : [];
  const safePhotos = Array.isArray(photos) ? photos : [];
  const safePersons = Array.isArray(persons) ? persons : [];
  const safeRecentResponses = Array.isArray(recentResponses) ? recentResponses : [];
  const safeInvitationSteps = Array.isArray(invitationSteps) ? invitationSteps : [];
  const safeChecklist = Array.isArray(checklist) ? checklist : [];
  const safeMessages = Array.isArray(messages) ? messages : [];
  const safeCheckedInList = Array.isArray(checkedInList) ? checkedInList : [];

  // WICHTIG: useMemo muss VOR dem frühen Return stehen, damit die Hook-Anzahl
  // zwischen Renders konstant bleibt (React Rules of Hooks). Sonst führt ein
  // Render mit aktion=null (DetailSkeleton) zu weniger Hooks als ein Render
  // mit geladener aktion → "Rendered more hooks than during the previous render".
  const { availablePersons, yes, no, maybe, pend, filteredInvites } = useMemo(() => {
    // Nur Personen mit App-Konto sind einladbar (keine Einladungslinks mehr).
    const availablePersons = safePersons.filter(
      person => person.has_profile !== 0 && !safeInvites.some(invite => invite.person_id === person.id),
    );
    const yes = safeInvites.filter((i) => i.status === "yes");
    const no = safeInvites.filter((i) => i.status === "no");
    const maybe = safeInvites.filter((i) => i.status === "maybe");
    const pend = safeInvites.filter((i) => !i.status || i.status === "pending");
    const filteredInvites =
      filter === "all" ? safeInvites
      : filter === "yes" ? yes
      : filter === "no" ? no
      : filter === "maybe" ? maybe
      : pend;
    return { availablePersons, yes, no, maybe, pend, filteredInvites };
  }, [safeInvites, safePersons, filter]);

  const [remindingAll, setRemindingAll] = useState(false);

  if (!aktion) return <DetailSkeleton />;

  const personName = (inv: any) => inv.name_snapshot || inv.current_name || "Unbekannt";

  const remindOne = async (inv: any) => {
    try {
      const res = await fetch(`/api/admin/events/${id}/invites/${inv.id}/resend`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) toast.success(`${personName(inv)} wurde erinnert`);
      else toast.error(data.error || "Erinnerung fehlgeschlagen");
    } catch {
      toast.error("Verbindungsfehler");
    }
  };

  const remindAllPending = async () => {
    setRemindingAll(true);
    try {
      const res = await fetch(`/api/admin/events/${id}/remind-pending`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      const notified = data.notified ?? data.count ?? 0;
      const without = data.without_profile ?? 0;
      if (notified > 0) toast.success(`${notified} ${notified === 1 ? "Person" : "Personen"} erinnert`);
      if (without > 0) toast(`${without} ohne App-Profil – bitte den persönlichen Link teilen`, { duration: 6000 });
      if (notified === 0 && without === 0) toast("Niemand mehr offen");
    } catch (e: any) {
      toast.error(e?.message || "Erinnerung fehlgeschlagen");
    } finally {
      setRemindingAll(false);
    }
  };

  const isPast = new Date(aktion.date).getTime() < Date.now();
  const pendingWithoutProfile = pend.filter((i: any) => !i.has_profile).length;
  const withoutProfileCount = safePersons.filter(
    (p: any) => p.has_profile === 0 && !safeInvites.some((i) => i.person_id === p.id),
  ).length;
  const checkedInCount = safeCheckedInList.filter((p) => p.checked_in === 1).length;
  const filteredCheckin = safeCheckedInList.filter((p) => p.name.toLowerCase().includes(checkinSearch.toLowerCase()));

  const tabs = [
    { id: "overview", label: "Übersicht", icon: Calendar },
    ...(aktion.route_link ? [{ id: "route", label: "Route", icon: Compass }] : []),
    { id: "participants", label: "Teilnehmer", icon: Users, count: safeInvites.length },
    { id: "carpools", label: "Fahrten", icon: Car, count: safeCarpools.length },
    { id: "polls", label: "Umfragen", icon: BarChart2, count: safePolls.length },
    { id: "planung", label: "Planung", icon: ClipboardList },
    { id: "photos", label: "Fotos", icon: Camera, count: safePhotos.length },
  ];
  const filterTabs = [
    { id: "all", label: "Alle", count: safeInvites.length },
    { id: "yes", label: "Dabei", count: yes.length },
    { id: "maybe", label: "Vielleicht", count: maybe.length },
    { id: "no", label: "Absage", count: no.length },
    { id: "pending", label: "Offen", count: pend.length },
  ];
  const inviteModes = [
    { id: "single", label: "Einzeln" },
    { id: "all", label: "Mehrere" },
    { id: "supportPoints", label: "Stützpunkte" },
  ];
  const inviteDisabled = isSubmittingInvite || (
    inviteMode === "single" ? !selectedPersonId : inviteMode === "all" ? selectedPersonIds.length === 0 : selectedSupportPointIds.length === 0
  );

  return (
    <div className="mx-auto max-w-2xl">
      {/* Kopfzeile: zurück + Werkzeuge */}
      <div className="flex items-center justify-between gap-2">
        <ButtonLink to="/orga" variant="ghost" icon={ArrowLeft} className="-ml-2">
          Orga-Übersicht
        </ButtonLink>
        <div className="flex items-center gap-1.5">
          <IconButton
            icon={Pencil}
            label="Aktion bearbeiten"
            variant="secondary"
            onClick={() => setEditOpen(true)}
          />
          <Button variant="outline" size="sm" icon={QrCode} onClick={handleStartCheckin}>
            Check-in
          </Button>
          <ActionMenu
            triggerLabel="Weitere Aktionen"
            align="end"
            items={[
              ...(aktion.location ? [{ label: "Anreise planen", icon: TrainFront, onClick: () => setShowTransit(true) }] : []),
              { label: "Teilnehmende als CSV", icon: Download, onClick: () => downloadCSV(formatInviteesForCSV(invites), `teilnehmer-${aktion.id}`) },
            ]}
          />
        </div>
      </div>

      <MemberEventHero
        title={aktion.title ?? "Aktion"}
        date={aktion.date}
        location={aktion.location}
        type={aktion.type}
        status={null}
        hideStatus
        attendingCount={yes.length}
        deadline={aktion.response_deadline}
        isPast={isPast}
      />

      <Scoreboard
        className="mt-4"
        items={[
          { label: "Dabei", value: yes.length, tone: "success", icon: CheckCircle },
          { label: "Vielleicht", value: maybe.length, tone: maybe.length > 0 ? "warning" : "neutral", icon: HelpCircle },
          { label: "Absage", value: no.length, tone: no.length > 0 ? "danger" : "neutral", icon: XCircle },
          { label: "Offen", value: pend.length, icon: Hourglass, hint: `von ${safeInvites.length}` },
        ]}
      />

      <MemberEventTabs tabs={tabs} activeTab={activeTab} onSelect={setActiveTab} />

      {/* ── Übersicht ─────────────────────────────────────────── */}
      {activeTab === "overview" && (
        <div className="space-y-4 pt-4">
          {isPast && <EventFeedbackPanel eventId={aktion.id} checkedInCount={checkedInCount} />}
          {!isPast && (
            <Panel label="Rückmeldungen einsammeln" action={<Sticker tone={pend.length > 0 ? "warning" : "success"}>{pend.length} offen</Sticker>}>
              <p className="text-sm leading-relaxed text-text-muted">
                Erinnert alle, die noch nicht geantwortet haben, per App und Push.
                {pendingWithoutProfile > 0 && <> {pendingWithoutProfile} der Offenen {pendingWithoutProfile === 1 ? "hat" : "haben"} kein App-Profil und {pendingWithoutProfile === 1 ? "wird" : "werden"} nicht erreicht.</>}
              </p>
              <Button className="mt-3" block icon={BellRing} loading={remindingAll} disabled={pend.length === 0} onClick={remindAllPending}>
                Alle Offenen erinnern
              </Button>
            </Panel>
          )}

          <MerchPickupsPanel eventId={aktion.id} />

          {weather?.day2 && (
            <HeatWarning tempMax={weather.day2.temp} tempMin={weather.day2.tempMin} rainProb={weather.day2.rainProb} location={aktion.location} variant="banner" />
          )}

          {aktion.description && (
            <Panel label="Worum geht's">
              <p className="whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-text-muted">{aktion.description}</p>
            </Panel>
          )}

          {safeRecentResponses.length > 0 && (
            <Panel label="Letzte Rückmeldungen">
              <ul className="divide-y divide-border">
                {[...safeRecentResponses].reverse().slice(0, 8).map((r, i) => {
                  const st = rsvpMeta(r.status);
                  return (
                    <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{r.name_snapshot}</span>
                        <span className="shrink-0 text-xs text-text-dim">
                          {r.responded_at ? formatDistanceToNow(parseISO(r.responded_at), { addSuffix: true, locale: de }) : "–"}
                        </span>
                        <Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>
                      </div>
                      {r.comment && <p className="mt-1 text-sm text-text-muted">„{r.comment}“</p>}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          {aktion.location && (
            <Panel
              label="Treffpunkt"
              action={
                <Button variant="ghost" size="sm" icon={TrainFront} onClick={() => setShowTransit(true)} className="-mr-2">
                  Anreise
                </Button>
              }
            >
              {aktion.meeting_point && <p className="mb-3 text-sm font-semibold text-text">{aktion.meeting_point}</p>}
              <div className="relative overflow-hidden rounded-md">
                <MapComponent location={aktion.location} latitude={aktion.latitude} longitude={aktion.longitude} height="h-52 sm:h-64" />
              </div>
              <Button variant="secondary" icon={Calendar} block className="mt-3" onClick={() => generateVCalendar(aktion, window.location.href)}>
                In Kalender eintragen
              </Button>
            </Panel>
          )}

          {weather && (
            <Panel label="Wetter vor Ort" padding="none">
              <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
                {[weather.day1, weather.day2, weather.day3].map((day, i) =>
                  day ? (
                    <div key={i} className="flex flex-col items-center gap-1 px-2 py-3 text-center">
                      <span className="font-display text-micro font-bold uppercase tracking-[0.1em] text-text-dim">{formatDayLabel(day.date, i - 1)}</span>
                      <span className="bc-number text-[1.75rem] text-text">{day.temp}°</span>
                      <span className="text-xs leading-tight text-text-dim">{day.condition}</span>
                    </div>
                  ) : (
                    <div key={i} />
                  )
                )}
              </div>
            </Panel>
          )}
        </div>
      )}

      {/* ── Route ─────────────────────────────────────────────── */}
      {activeTab === "route" && aktion.route_link && (
        <div className="pt-4">
          <Panel label="Laufroute">
            <p className="mb-3 text-sm leading-relaxed text-text-muted">
              Eingebettete Karte aus dem Routen-Link. Mitglieder sehen dieselbe Ansicht. Den Link änderst du beim Bearbeiten der Aktion.
            </p>
            <RouteEmbed url={aktion.route_link} />
          </Panel>
        </div>
      )}

      {/* ── Teilnehmer ────────────────────────────────────────── */}
      {activeTab === "participants" && (
        <div className="space-y-3 pt-4">
          <GuestLinkPanel eventId={id} />
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-text">Teilnehmer</h2>
            <Button
              size="sm"
              icon={isAddingParticipant ? X : UserPlus}
              variant={isAddingParticipant ? "secondary" : "primary"}
              onClick={() => {
                if (isAddingParticipant) resetInviteSelection();
                setIsAddingParticipant(!isAddingParticipant);
              }}
            >
              {isAddingParticipant ? "Schließen" : "Einladen"}
            </Button>
          </div>

          {isAddingParticipant && (
            <Panel label="Personen einladen" bar="accent">
              {withoutProfileCount > 0 && (
                <p className="mb-3 flex items-start gap-2 text-sm text-text-dim">
                  <UserX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {withoutProfileCount} {withoutProfileCount === 1 ? "Person hat" : "Personen haben"} noch kein App-Profil und {withoutProfileCount === 1 ? "fehlt" : "fehlen"} hier.
                    Schick zuerst den Onboarding-Link (<Link to="/einstellungen?tab=verein" className="font-semibold text-accent underline-offset-2 hover:underline">Einstellungen → Verein → Einladungs-Links</Link>).
                  </span>
                </p>
              )}
              <Tabs
                variant="segmented"
                label="Einladungsart"
                items={inviteModes}
                value={inviteMode}
                onChange={(mode) => {
                  setInviteMode(mode as InviteMode);
                  setSelectedPersonId("");
                  setSelectedSupportPointIds([]);
                  setSelectedPersonIds(mode === "all" ? availablePersons.map((person) => person.id) : []);
                }}
              />

              <div className="mt-3">
                {inviteMode === "single" && (
                  <Select
                    id="invite-person"
                    label="Person"
                    value={selectedPersonId}
                    onChange={(e) => setSelectedPersonId(e.target.value)}
                  >
                    <option value="">Person auswählen …</option>
                    {availablePersons.map((person) => (
                      <option key={person.id} value={person.id}>{person.name}</option>
                    ))}
                  </Select>
                )}

                {inviteMode === "all" && (
                  availablePersons.length > 0 ? (
                    <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
                      {availablePersons.map((person) => {
                        const isSelected = selectedPersonIds.includes(person.id);
                        return (
                          <li key={person.id}>
                            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-elevated">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => setSelectedPersonIds((current) => e.target.checked ? [...current, person.id] : current.filter((pid) => pid !== person.id))}
                                className="h-5 w-5 shrink-0 accent-[var(--color-accent)]"
                              />
                              <Avatar name={person.name} avatarUrl={person.avatar_url} size="sm" />
                              <span className="min-w-0 flex-1 truncate text-sm text-text">{person.name}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="py-4 text-center text-sm text-text-dim">Alle Mitglieder sind bereits eingeladen.</p>
                  )
                )}

                {inviteMode === "supportPoints" && (
                  safeSupportPoints.length > 0 ? (
                    <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
                      {safeSupportPoints.map((sp) => {
                        const isSelected = selectedSupportPointIds.includes(sp.id);
                        return (
                          <li key={sp.id}>
                            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-elevated">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => setSelectedSupportPointIds((current) => e.target.checked ? [...current, sp.id] : current.filter((sid) => sid !== sp.id))}
                                className="h-5 w-5 shrink-0 accent-[var(--color-accent)]"
                              />
                              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: sp.color }} aria-hidden="true" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold text-text">{sp.name}</span>
                                <span className="block text-xs text-text-dim">{sp.member_count} Mitglied{sp.member_count === 1 ? "" : "er"}</span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <EmptyState
                      compact
                      icon={Users}
                      title="Noch keine Stützpunkte"
                      action={<ButtonLink to="/persons" variant="secondary" size="sm">Stützpunkte verwalten</ButtonLink>}
                    />
                  )
                )}
              </div>

              <div className="mt-3 flex gap-2">
                <Button
                  block
                  icon={UserPlus}
                  loading={isSubmittingInvite}
                  disabled={inviteDisabled}
                  onClick={inviteMode === "single" ? handleAddParticipant : inviteMode === "all" ? handleBulkInvite : handleSupportPointInvite}
                >
                  {isSubmittingInvite
                    ? "Wird eingeladen …"
                    : inviteMode === "single"
                      ? "Einladen"
                      : inviteMode === "all"
                        ? `${selectedPersonIds.length} einladen`
                        : `${selectedSupportPointIds.length} Stützpunkt${selectedSupportPointIds.length === 1 ? "" : "e"} einladen`}
                </Button>
                {inviteMode !== "single" && (
                  <IconButton
                    icon={X}
                    label="Auswahl zurücksetzen"
                    variant="secondary"
                    onClick={() => (inviteMode === "all" ? setSelectedPersonIds([]) : setSelectedSupportPointIds([]))}
                  />
                )}
              </div>
            </Panel>
          )}

          <div className="sticky top-[var(--app-header-h)] z-20 -mx-[var(--page-gutter)] bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
            <Tabs label="Nach Status filtern" items={filterTabs} value={filter} onChange={setFilter} />
          </div>

          <Panel padding="none">
            {filteredInvites.length === 0 ? (
              <EmptyState compact icon={Users} title="Keine Teilnehmer" hint="In dieser Auswahl ist niemand." />
            ) : (
              <ul className="divide-y divide-border">
                {filteredInvites.map((inv) => {
                  const st = rsvpMeta(inv.status);
                  const name = inv.name_snapshot || inv.current_name || "Unbekannt";
                  return (
                    <li key={inv.id} className="flex items-start gap-3 px-4 py-3">
                      <Avatar name={name} avatarUrl={null} size="sm" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-text">{name}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>
                          {inv.guests_count > 0 && <Sticker>+{inv.guests_count} {inv.guests_count === 1 ? "Gast" : "Gäste"}</Sticker>}
                          {!inv.has_profile && <Sticker icon={UserX} title="Kein App-Profil – kann nicht antworten oder erinnert werden">Kein Profil</Sticker>}
                        </div>
                        {inv.comment && (
                          <p className="mt-1.5 flex items-start gap-1.5 text-sm text-text-muted">
                            <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                            <span className="whitespace-pre-wrap break-words">{inv.comment}</span>
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center">
                        <ActionMenu
                          triggerLabel={`Aktionen für ${name}`}
                          triggerTitle="Aktionen"
                          items={[
                            ...(st.status === "pending" && inv.has_profile ? [{ label: "Erinnern", icon: BellRing, onClick: () => remindOne(inv) }] : []),
                            {
                              label: "Bearbeiten",
                              icon: Edit2,
                              onClick: () => {
                                setEditingInvitee(inv);
                                setEditForm({ status: inv.status || "pending", comment: inv.comment || "", guests: inv.guests_count || 0 });
                              },
                            },
                            { label: "Entfernen", icon: Trash2, danger: true, onClick: () => setDeleteInviteeId(inv.id) },
                          ]}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {/* ── Fahrten ───────────────────────────────────────────── */}
      {activeTab === "carpools" && (
        <div className="space-y-3 pt-4">
          <h2 className="font-display text-xl font-bold text-text">Fahrgemeinschaften</h2>
          {loadingCarpools ? (
            <div className="flex justify-center py-10" role="status" aria-label="Lade Fahrten">
              <Loader2 className="h-5 w-5 animate-spin text-text-dim" />
            </div>
          ) : safeCarpools.length === 0 ? (
            <EmptyState icon={Car} title="Keine Fahrgemeinschaften" hint="Mitglieder bieten Fahrten über die Aktionsseite oder den Einladungslink an." />
          ) : (
            safeCarpools.map((car) => {
              const occupied = car.passengers?.length || 0;
              const isTrain = car.transport_type === "train";
              return (
                <Panel key={car.id} bar={isTrain ? "info" : "accent"}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Avatar name={car.driver_name} avatarUrl={car.driver_avatar} size="sm" />
                        <span className="truncate text-sm font-bold text-text">{car.driver_name}</span>
                        <Sticker tone={isTrain ? "info" : "neutral"} icon={isTrain ? TrainFront : Car}>{isTrain ? "Bahn" : "Auto"}</Sticker>
                      </div>
                      <p className="mt-2 text-sm text-text-muted">
                        <span className="font-semibold text-text">{isTrain ? "Abfahrt" : "Start"}:</span> {car.start_location} · {car.start_time}
                      </p>
                      {car.notes && <p className="mt-1 text-sm text-text-dim">„{car.notes}“</p>}
                    </div>
                    <IconButton icon={Trash2} label="Fahrt löschen" variant="danger" onClick={() => setCarpoolToDelete(car.id)} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                    <span className="bc-label bc-label--plain mr-1">{car.max_seats - occupied} von {car.max_seats} frei</span>
                    {Array.from({ length: car.max_seats }).map((_, idx) => {
                      const passenger = car.passengers?.[idx];
                      return passenger ? <Sticker key={idx} tone="success">{passenger.name}</Sticker> : <Sticker key={idx}>Frei</Sticker>;
                    })}
                  </div>
                </Panel>
              );
            })
          )}
        </div>
      )}

      {/* ── Umfragen ──────────────────────────────────────────── */}
      {activeTab === "polls" && (
        <div className="pt-4">
          <EventPolls
            eventId={id}
            polls={polls}
            onLoadPolls={loadPolls}
            onVote={handlePollVote}
            onUnvote={handlePollUnvote}
            onCreate={handleCreatePoll}
          />
        </div>
      )}

      {/* ── Planung ───────────────────────────────────────────── */}
      {activeTab === "planung" && (
        <div className="space-y-4 pt-4">
          <Panel
            label="Benachrichtigungs-Schritte"
            action={
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                className="-mr-2"
                onClick={() => {
                  setEditingStep(null);
                  setStepForm({ name: "", message: "", scheduled_at: "" });
                  setShowStepModal(true);
                }}
              >
                Schritt
              </Button>
            }
          >
            {safeInvitationSteps.length === 0 ? (
              <EmptyState compact icon={Send} title="Keine Schritte" hint="Plane Erinnerungen oder Infos, die an alle Eingeladenen gehen." />
            ) : (
              <ul className="divide-y divide-border">
                {safeInvitationSteps.map((step: any) => (
                  <li key={step.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-text">{step.name}</p>
                        <p className="mt-0.5 line-clamp-2 text-sm text-text-muted">{step.message}</p>
                      </div>
                      <div className="flex shrink-0 items-center">
                        <IconButton
                          icon={Edit2}
                          label={`${step.name} bearbeiten`}
                          onClick={() => {
                            setEditingStep(step);
                            setStepForm({ name: step.name, message: step.message, scheduled_at: step.scheduled_at || "" });
                            setShowStepModal(true);
                          }}
                        />
                        <IconButton icon={Trash2} label={`${step.name} löschen`} variant="danger" onClick={() => handleDeleteStep(step.id)} />
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <Sticker icon={Clock}>{step.scheduled_at ? format(parseISO(step.scheduled_at), "dd.MM. HH:mm") : "Manuell"}</Sticker>
                      {!step.sent_at ? (
                        <Button size="sm" variant="outline" icon={Send} onClick={() => handleTriggerStep(step.id)}>
                          Jetzt senden
                        </Button>
                      ) : (
                        <Sticker tone="success" icon={CheckCircle}>Gesendet</Sticker>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            label="Packliste"
            action={
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                className="-mr-2"
                onClick={() => {
                  setChecklistForm({ item_name: "", notes: "", quantity: 1 });
                  setShowChecklistModal(true);
                }}
              >
                Eintrag
              </Button>
            }
          >
            {safeChecklist.length === 0 ? (
              <EmptyState compact icon={ClipboardList} title="Packliste ist leer" hint="Trag ein, was mitgebracht werden soll." />
            ) : (
              <ul className="divide-y divide-border">
                {safeChecklist.map((item: any) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-text">{item.item_name}</span>
                        {item.quantity > 1 && <Sticker tone="accent">{item.quantity}×</Sticker>}
                      </div>
                      {item.notes && <p className="mt-0.5 text-sm text-text-dim">{item.notes}</p>}
                      <p className={`mt-1 text-xs font-semibold ${item.claimer_name ? "text-success" : "text-text-dim"}`}>
                        {item.claimer_name ? `Bringt ${item.claimer_name} mit` : "Noch offen"}
                      </p>
                    </div>
                    <IconButton icon={Trash2} label={`${item.item_name} löschen`} variant="danger" onClick={() => handleDeleteChecklistItem(item.id)} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel label="Pinnwand der Aktion">
            <form onSubmit={handlePostMessage} className="flex items-end gap-2">
              <Input
                wrapperClassName="flex-1"
                aria-label="Nachricht als Orga"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder="Als Orga schreiben …"
              />
              <IconButton type="submit" icon={Send} label="Nachricht senden" variant="primary" disabled={!newMessage.trim()} />
            </form>
            {safeMessages.length === 0 ? (
              <p className="mt-4 border-t border-border pt-4 text-center text-sm text-text-dim">Noch keine Nachrichten.</p>
            ) : (
              <ul className="mt-4 divide-y divide-border border-t border-border">
                {safeMessages.map((msg: any) => (
                  <li key={msg.id} className="py-3 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-text">{msg.is_admin ? "Orga" : msg.person_name}</span>
                          {msg.is_admin && <Sticker tone="accent">Orga</Sticker>}
                          <span className="text-xs tabular-nums text-text-dim">{format(parseISO(msg.created_at), "dd.MM. HH:mm")}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-text-muted">{msg.message}</p>
                      </div>
                      <IconButton icon={Trash2} label="Nachricht löschen" variant="danger" className="-my-2 -mr-2" onClick={() => handleDeleteMessage(msg.id)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {/* ── Fotos ─────────────────────────────────────────────── */}
      {activeTab === "photos" && (
        <div className="space-y-3 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-text">Fotogalerie</h2>
            <label className={buttonClasses({ variant: "primary", size: "sm", className: "cursor-pointer" })}>
              {uploadingPhoto ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Camera className="h-4 w-4" aria-hidden="true" />}
              {uploadingPhoto ? "Wird verkleinert …" : "Hochladen"}
              <input type="file" accept="image/*" disabled={uploadingPhoto} onChange={handlePhotoUpload} className="sr-only" />
            </label>
          </div>
          {loadingPhotos ? (
            <div className="flex justify-center py-10" role="status" aria-label="Lade Fotos">
              <Loader2 className="h-5 w-5 animate-spin text-text-dim" />
            </div>
          ) : safePhotos.length === 0 ? (
            <EmptyState icon={Camera} title="Noch keine Fotos" hint="Lade das erste Foto dieser Aktion hoch." />
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {safePhotos.map((photo) => (
                <div key={photo.id} className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-surface-elevated">
                  <button type="button" onClick={() => setLightboxPhoto(photo)} className="block h-full w-full" aria-label={`Foto von ${photo.creator_name} öffnen`}>
                    <img src={photo.url} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  </button>
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/85 to-transparent pl-2.5 pt-6">
                    <span className="truncate text-xs font-semibold text-white">{photo.creator_name}</span>
                    <IconButton
                      icon={Trash2}
                      label="Foto löschen"
                      className="pointer-events-auto text-white/80 hover:bg-danger/25 hover:text-white"
                      onClick={() => handleDeletePhoto(photo.id)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <EventDetailsModals
        editingInvitee={editingInvitee}
        setEditingInvitee={setEditingInvitee}
        editForm={editForm}
        setEditForm={setEditForm}
        handleEditInvitee={handleEditInvitee}
        deleteInviteeId={deleteInviteeId}
        setDeleteInviteeId={setDeleteInviteeId}
        handleDeleteInvitee={handleDeleteInvitee}
        showStepModal={showStepModal}
        setShowStepModal={setShowStepModal}
        editingStep={editingStep}
        setEditingStep={setEditingStep}
        stepForm={stepForm}
        setStepForm={setStepForm}
        handleCreateStep={handleCreateStep}
        handleEditStep={handleEditStep}
        showChecklistModal={showChecklistModal}
        setShowChecklistModal={setShowChecklistModal}
        checklistForm={checklistForm}
        setChecklistForm={setChecklistForm}
        handleCreateChecklistItem={handleCreateChecklistItem}
      />

      <TransitPlanner
        isOpen={showTransit}
        onClose={() => setShowTransit(false)}
        destination={aktion.location}
        destinationName={aktion.location}
        eventStartTime={aktion.date}
      />

      {/* QR-Check-in */}
      <Sheet isOpen={showCheckinModal} onClose={() => setShowCheckinModal(false)} desktopCenter title="Check-in vor Ort">
        <div className="space-y-4 pb-1">
          <div className="flex flex-col items-center gap-3">
            <img
              // Lokaler Endpunkt (funktioniert offline); Fallback auf qrserver.com.
              src={`/api/public/checkin-qr?eventId=${id}&${checkinQuery}&origin=${encodeURIComponent(window.location.origin)}`}
              onError={(e) => {
                const img = e.currentTarget as HTMLImageElement;
                if (!img.dataset.fallback) {
                  img.dataset.fallback = "1";
                  img.src = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&color=141310&bgcolor=f6f0e6&qzone=2&data=${encodeURIComponent(
                    `${window.location.origin}/checkin/${id}?${checkinQuery}`
                  )}`;
                }
              }}
              alt="Check-in-QR-Code"
              className="h-52 w-52 rounded-md bg-[#f6f0e6] p-2"
            />
            <p className="max-w-sm text-center text-sm leading-relaxed text-text-muted">
              Mitglieder scannen den Code mit der <strong className="text-text">Handykamera</strong> und sind sofort eingecheckt.
            </p>
          </div>

          <div className="border-t border-border pt-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="bc-label bc-label--plain">Anwesend</p>
              <Sticker tone="success">{checkedInCount} / {safeCheckedInList.length}</Sticker>
            </div>
            <Input
              aria-label="Person suchen"
              icon={Search}
              value={checkinSearch}
              onChange={(e) => setCheckinSearch(e.target.value)}
              placeholder="Name suchen …"
            />
            <ul className="mt-2 max-h-64 divide-y divide-border overflow-y-auto">
              {filteredCheckin.map((person) => {
                const isIn = person.checked_in === 1;
                return (
                  <li key={person.person_id}>
                    <button
                      type="button"
                      onClick={() => toggleManualCheckin(person.person_id, person.checked_in)}
                      aria-pressed={isIn}
                      className="flex min-h-12 w-full items-center gap-3 px-1 text-left hover:bg-surface-elevated"
                    >
                      <span className={`min-w-0 flex-1 truncate text-sm ${isIn ? "font-bold text-text" : "text-text-muted"}`}>{person.name}</span>
                      {isIn ? (
                        <Sticker tone="success" icon={CheckCircle}>
                          {person.checked_in_at ? format(parseISO(person.checked_in_at), "HH:mm", { locale: de }) : "Anwesend"}
                        </Sticker>
                      ) : (
                        <span className="text-xs font-semibold text-text-dim">Einchecken</span>
                      )}
                    </button>
                  </li>
                );
              })}
              {safeCheckedInList.length === 0 && (
                <li className="py-6 text-center text-sm text-text-dim">Niemand auf der Einladungsliste.</li>
              )}
            </ul>
          </div>
        </div>
      </Sheet>

      {lightboxPhoto && (
        <PhotoLightbox
          photos={photos}
          initialPhotoId={lightboxPhoto.id}
          canDeleteAdmin={true}
          onClose={() => setLightboxPhoto(null)}
          onDelete={(photoId) => {
            setLightboxPhoto(null);
            handleDeletePhoto(photoId);
          }}
        />
      )}

      <ConfirmModal
        isOpen={photoToDelete !== null}
        title="Foto löschen"
        message="Möchtest du dieses Foto wirklich löschen?"
        confirmLabel="Löschen"
        onConfirm={confirmDeletePhoto}
        onCancel={() => setPhotoToDelete(null)}
      />

      <ConfirmModal
        isOpen={carpoolToDelete !== null}
        title="Fahrt löschen"
        message="Möchtest du diese Fahrgemeinschaft als Admin wirklich löschen?"
        confirmLabel="Löschen"
        onConfirm={confirmDeleteCarpool}
        onCancel={() => setCarpoolToDelete(null)}
      />
      <EventFormSheet isOpen={editOpen} event={aktion} onClose={() => setEditOpen(false)} onSaved={reloadAktion} />
    </div>
  );
}
