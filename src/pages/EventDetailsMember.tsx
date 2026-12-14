import React, { useState, useEffect } from "react";
import { useParams, Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft, Users, CheckCircle, Calendar, Send, TrainFront, Hourglass, MessageSquare, Car,
  Plus, Minus, Trash2, Star, Check, BarChart2, ClipboardList, Camera, QrCode, Compass,
  ChevronRight, Loader2,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { de } from "date-fns/locale";
import toast from "react-hot-toast";
import MapComponent from "../components/MapComponent";
import Avatar from "../components/Avatar";
import TransitPlanner from "../components/TransitPlanner";
import RouteEmbed from "../components/RouteEmbed";
import { generateVCalendar } from "../lib/calendar";
import { fetchWeather, formatDayLabel, WeatherData } from "../lib/weather";
import { HeatWarning } from "../components/event-details/HeatWarning";
import EmptyState from "../components/ui/EmptyState";
import MemberEventHero from "../components/event-details/MemberEventHero";
import MemberEventTabs from "../components/event-details/MemberEventTabs";
import RsvpControl from "../components/ui/RsvpControl";
import Panel from "../components/ui/Panel";
import Sticker from "../components/ui/Sticker";
import Button, { ButtonLink } from "../components/ui/Button";
import IconButton from "../components/ui/IconButton";
import Sheet from "../components/ui/Sheet";
import Tabs from "../components/ui/Tabs";
import { Input, Textarea } from "../components/ui/Field";
import { useRsvpUndo } from "../hooks/useRsvpUndo.tsx";
import { useDeclineReason } from "../hooks/useDeclineReason.tsx";
import { respondRsvp } from "../lib/offlineRsvp";
import { compressImage } from "../lib/imageUtils";
import { submitWrite } from "../lib/offlineWrites.ts";
import { uploadPhoto } from "../lib/offlinePhotos.ts";
import { DetailSkeleton } from "../components/ui/Skeleton";
import ConfirmModal from "../components/ConfirmModal";
import PhotoLightbox from "../components/event-details/PhotoLightbox.tsx";
import { normalizeRsvpStatus, rsvpMeta } from "../lib/rsvpStatus";
import { isMaybeAllowed } from "../lib/eventTiming";

export default function EventDetailsMember() {
  const { id } = useParams();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [showTransit, setShowTransit] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const { showUndoToast } = useRsvpUndo();
  const { askReason: askDeclineReason, dialog: declineDialog } = useDeclineReason();
  // Push-Action „Absage" öffnet die Seite mit ?absage=1 — dann direkt das
  // Grund-Sheet zeigen (Absage geht nur mit Grund, nicht still aus der Notification).
  const handleRsvpRef = React.useRef<((status: "yes" | "no" | "maybe") => Promise<void>) | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  // Mitfahrzentrale / Car-pooling
  const [carpools, setCarpools] = useState<any[]>([]);
  const [loadingCarpools, setLoadingCarpools] = useState(false);
  const [showCarModal, setShowCarModal] = useState(false);
  const [carForm, setCarForm] = useState({ transport_type: "car", train_number: "", start_location: "", start_time: "", max_seats: 4, notes: "" });

  // Pinnwand / Kommentare
  const [newMessage, setNewMessage] = useState("");
  const [postingMessage, setPostingMessage] = useState(false);

  // RSVP: Gäste-Anzahl (wird mit der nächsten Rückmeldung gespeichert)
  const [guestsCount, setGuestsCount] = useState(0);

  // Bewertung
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState("");
  const [submittingRating, setSubmittingRating] = useState(false);
  const [hasRated, setHasRated] = useState(false);

  // Fotos
  const [photos, setPhotos] = useState<any[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<any | null>(null);
  const [photoToDelete, setPhotoToDelete] = useState<number | null>(null);
  const [carpoolToDelete, setCarpoolToDelete] = useState<number | null>(null);

  // RSVP: Gäste-Anzahl aus dem Invitee übernehmen, sobald die Daten da sind.
  // WICHTIG: Muss im Hook-Block stehen (nicht hinter bedingten Returns),
  // sonst warf React „Rendered more hooks than during the previous render".
  useEffect(() => {
    if (data?.invitee) setGuestsCount(data.invitee.guests_count || 0);
  }, [data?.invitee]);

  const fetchData = async () => {
    try {
      const res = await fetch(`/api/public/events/${id}`);
      if (!res.ok) throw new Error("Fehler beim Laden");
      const json = await res.json();
      setData(json);
      
    } catch (e: any) {
      toast.error(e.message || "Event konnte nicht geladen werden");
    } finally {
      setLoading(false);
    }
  };

  // Offline gesammelte Rückmeldungen wurden nachgesendet → still neu laden.
  useEffect(() => {
    const onSynced = () => fetchData();
    window.addEventListener("jt-offline-rsvp-synced", onSynced);
    return () => window.removeEventListener("jt-offline-rsvp-synced", onSynced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        toast.success("Hochgeladen – +5 XP", { id: toastId });
        loadPhotos();
      } else if (result.status === 'queued') {
        toast.success("Offline – Foto wird nachgereicht", { id: toastId });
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
      toast.success("Fahrt gelöscht");
      loadCarpools();
    } catch {
      toast.error("Fahrt konnte nicht gelöscht werden");
    } finally {
      setCarpoolToDelete(null);
    }
  };

  useEffect(() => {
    const ctrl = new AbortController();
    // Ein einziger Controller für alle 3 parallele Loads. Cleanup abortet alle.
    const opts = { signal: ctrl.signal } as const;
    // fetchData: rewired für signal (in-place)
    const fetchDataLocal = async () => {
      try {
        const res = await fetch(`/api/public/events/${id}`, opts);
        if (!res.ok) throw new Error("Fehler beim Laden");
        const json = await res.json();
        if (ctrl.signal.aborted) return;
        setData(json);
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        toast.error(e.message || "Event konnte nicht geladen werden");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    };
    const loadCarpoolsLocal = async () => {
      setLoadingCarpools(true);
      try {
        const res = await fetch(`/api/public/events/${id}/carpools`, opts);
        if (res.ok) {
          const data = await res.json();
          if (!ctrl.signal.aborted) setCarpools(data);
        }
      } catch (e) {
        if (e?.name === 'AbortError') return;
        // silent
      }
      if (!ctrl.signal.aborted) setLoadingCarpools(false);
    };
    const loadPhotosLocal = async () => {
      setLoadingPhotos(true);
      try {
        const res = await fetch(`/api/public/events/${id}/photos`, opts);
        if (res.ok) {
          const data = await res.json();
          if (!ctrl.signal.aborted) setPhotos(data);
        }
      } catch (e) {
        if (e?.name === 'AbortError') return;
        // silent
      }
      if (!ctrl.signal.aborted) setLoadingPhotos(false);
    };
    fetchDataLocal();
    loadCarpoolsLocal();
    loadPhotosLocal();
    return () => ctrl.abort();
  }, [id]);

  useEffect(() => {
    if (data?.aktion?.location) {
      fetchWeather(data.aktion.location, data.aktion.date).then(setWeather).catch(() => {});
    }
  }, [data?.aktion?.location, data?.aktion?.date]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("absage") !== "1") return;
    // Erst auswerten, wenn die Daten zu genau dieser Aktion geladen sind.
    if (!data?.invitee || !data?.aktion || String(data.aktion.id) !== String(id)) return;
    params.delete("absage");
    const qs = params.toString();
    // Parameter über den Router entfernen, damit der Effekt nicht erneut feuert.
    navigate({ pathname: location.pathname, search: qs ? `?${qs}` : "", hash: location.hash }, { replace: true });
    if (new Date(data.aktion.date) < new Date()) return;
    if (data.aktion.response_deadline && new Date() > new Date(data.aktion.response_deadline)) {
      toast.error("Die Antwortfrist ist bereits abgelaufen.");
      return;
    }
    if (data.invitee.status === "no") return;
    void handleRsvpRef.current?.("no");
  }, [data, id, location.pathname, location.search, location.hash, navigate]);

  if (!id) {
    return <div className="p-8 text-center text-text-dim">Event nicht gefunden</div>;
  }

  if (loading) {
    return <DetailSkeleton />;
  }

  if (!data || !data.aktion) {
    return <div className="p-8 text-center text-text-dim">Event nicht gefunden oder kein Zugriff.</div>;
  }

  const { aktion, invitee, participants, checklist, polls, messages } = data;
  const isPast = new Date(aktion.date) < new Date();
  const maybeDisabled = !isPast && !isMaybeAllowed(aktion.date);

  // RSVP Handler
  const handleRsvp = async (status: "yes" | "no" | "maybe") => {
    const previousStatus = invitee.status;

    // Regel: Absage nur mit Grund. Abbrechen = keine Änderung.
    let comment: string | null = null;
    if (status === "no") {
      comment = await askDeclineReason(aktion.title);
      if (!comment) return;
    }

    // Rückmeldung mit Offline-Fallback: ohne Netz landet sie in der Queue
    // und wird beim nächsten Online-Moment still nachgesendet.
    const result = await respondRsvp(
      invitee.token,
      { status, comment, guests_count: guestsCount },
      { eventTitle: aktion.title }
    );

    if (result.ok === true) {
      const label = `Gespeichert: ${rsvpMeta(status).label}`;

      // Undo-Fenster (5s): Antwort zurücknehmen, Status vorher wiederherstellen.
      showUndoToast({
        token: invitee.token,
        label,
        previousStatus,
        onUndone: () => fetchData(),
      });
      fetchData();
      return;
    }

    if ("queued" in result) {
      // Optimistisch lokal setzen — der Sync-Refresh (jt-offline-rsvp-synced)
      // holt den Serverstand nach, sobald die Antwort durchgegangen ist.
      setData((d) => (d ? { ...d, invitee: { ...d.invitee, status } } : d));
      toast("Offline gespeichert – wird synchronisiert, sobald du online bist", { duration: 4000 });
      return;
    }

    toast.error(result.error || "Fehler beim Speichern");
  };

  handleRsvpRef.current = handleRsvp;

  // Gästezahl ändern; bei bereits abgegebener Antwort sofort speichern.
  const changeGuests = (delta: number) => {
    const next = Math.min(10, Math.max(0, guestsCount + delta));
    if (next === guestsCount) return;
    const previous = guestsCount;
    setGuestsCount(next);
    if (normalizeRsvpStatus(invitee.status) !== "pending" && !isPast) {
      // Gleicher Offline-Weg wie die Dabei/Vielleicht/Absage-Buttons: ohne
      // Netz in die Queue (pro Token gilt der letzte Stand), Serverfehler
      // setzen die Zahl zurück.
      void respondRsvp(
        invitee.token,
        { status: invitee.status, guests_count: next },
        { eventTitle: aktion.title }
      ).then((result) => {
        if (result.ok === true) return;
        if ("queued" in result) {
          toast("Offline gespeichert – wird synchronisiert, sobald du online bist", { id: "guests-offline", duration: 4000 });
          return;
        }
        setGuestsCount(previous);
        toast.error(result.error || "Gästezahl konnte nicht gespeichert werden");
      });
    }
  };

  // Checkliste claimen/unclaimen
  const handleChecklistClaim = async (itemId: number, isClaimed: boolean) => {
    try {
      const url = `/api/public/invite/${invitee.token}/checklist/${itemId}/${isClaimed ? "unclaim" : "claim"}`;
      const res = await fetch(url, { method: "PUT" });
      if (!res.ok) throw new Error("Fehler");
      toast.success(isClaimed ? "Gegenstand freigegeben" : "Du bringst es mit – +50 XP");
      fetchData();
    } catch {
      toast.error("Aktion fehlgeschlagen");
    }
  };

  // Poll vote
  const handlePollVote = async (pollId: number, optionId: number) => {
    const result = await submitWrite({
      id: `eventPoll:${pollId}`,
      url: `/api/public/invite/${invitee.token}/polls/${pollId}/vote`,
      body: { option_id: optionId },
      queuedAt: new Date().toISOString(),
    });
    if (result.status === 'ok') {
      toast.success("Stimme gezählt – +15 XP");
      fetchData();
    } else if (result.status === 'queued') {
      toast.success("Offline – Stimme wird nachgereicht");
    } else {
      toast.error("Abstimmen fehlgeschlagen");
    }
  };

  // Pinnwand Nachricht senden
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || postingMessage) return;
    setPostingMessage(true);
    try {
      const res = await fetch(`/api/public/invite/${invitee.token}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: newMessage.trim() }),
      });
      if (!res.ok) throw new Error();
      setNewMessage("");
      fetchData();
    } catch {
      toast.error("Nachricht konnte nicht gesendet werden");
    } finally {
      setPostingMessage(false);
    }
  };

  // Pinnwand Nachricht löschen (Nur eigene Nachrichten)
  const handleDeleteMessage = async (msgId: number) => {
    try {
      const res = await fetch(`/api/public/invite/${invitee.token}/messages/${msgId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      toast.success("Nachricht gelöscht");
      fetchData();
    } catch {
      toast.error("Löschen fehlgeschlagen");
    }
  };

  // Mitfahrzentrale: Fahrt anbieten
  const handleOfferCar = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`/api/public/events/${id}/carpools`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(carForm),
      });
      if (!res.ok) throw new Error("Fahrt konnte nicht angelegt werden");
      toast.success("Fahrt angeboten");
      setShowCarModal(false);
      setCarForm({ transport_type: "car", train_number: "", start_location: "", start_time: "", max_seats: 4, notes: "" });
      loadCarpools();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  // Mitfahrzentrale: Beitreten
  const handleJoinCar = async (carpoolId: number) => {
    try {
      const res = await fetch(`/api/public/events/${id}/carpools/${carpoolId}/join`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Beitritt fehlgeschlagen");
      }
      toast.success("Fahrgemeinschaft beigetreten");
      loadCarpools();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  // Mitfahrzentrale: Verlassen
  const handleLeaveCar = async (carpoolId: number) => {
    try {
      const res = await fetch(`/api/public/events/${id}/carpools/${carpoolId}/leave`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Austritt fehlgeschlagen");
      toast.success("Fahrgemeinschaft verlassen");
      loadCarpools();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  // Event bewerten
  const handleSendRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingRating(true);
    try {
      const res = await fetch(`/api/public/events/${id}/rate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stars: ratingStars, comment: ratingComment }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Fehler beim Speichern");
      }
      toast.success("Danke für dein Feedback – +10 XP");
      setHasRated(true);
      setRatingComment("");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSubmittingRating(false);
    }
  };

  // Gruppiere Teilnehmer
  const yes = participants.filter((p: any) => p.status === "yes");

  const attendingCount = yes.length + (invitee.status === "yes" ? 1 : 0);
  const openChecklistCount = checklist.filter((item: any) => !item.claimer_person_id).length;
  const openPollsCount = polls.filter((poll: any) => poll.is_closed !== 1).length;
  // Solange nichts beantwortet ist, bleibt die Entscheidung am unteren Rand
  // erreichbar — sie ist der Zweck dieser Ansicht.
  const showStickyRsvp = !isPast && normalizeRsvpStatus(invitee.status) === "pending";

  const tabs = [
    { id: "overview", label: "Übersicht", icon: Calendar },
    ...(aktion.route_link ? [{ id: "route", label: "Route", icon: Compass }] : []),
    { id: "participants", label: "Teilnehmer", icon: Users, count: participants.length + 1 },
    { id: "carpools", label: "Fahrten", icon: Car, count: carpools.length },
    { id: "polls", label: "Umfragen", icon: BarChart2, count: openPollsCount },
    { id: "checklist", label: "Packliste", icon: ClipboardList, count: openChecklistCount },
    { id: "board", label: "Pinnwand", icon: MessageSquare, count: messages.length },
    { id: "photos", label: "Fotos", icon: Camera, count: photos.length },
  ];

  const myStatus = rsvpMeta(invitee.status);
  const carTabs = [
    { id: "car", label: "Auto", icon: Car },
    { id: "train", label: "Zug", icon: TrainFront },
  ];

  return (
    <div className={`mx-auto max-w-2xl ${showStickyRsvp ? "pb-32 lg:pb-24" : ""}`}>
      {/* Kopfzeile: zurück, Anreise, Check-in */}
      <div className="flex items-center justify-between gap-2">
        <ButtonLink to="/" variant="ghost" icon={ArrowLeft} className="-ml-2">
          Übersicht
        </ButtonLink>
        <div className="flex items-center gap-1.5">
          {aktion.location && (
            <IconButton icon={TrainFront} label="Anreise planen" variant="secondary" onClick={() => setShowTransit(true)} />
          )}
          {aktion.location && invitee && (
            <Link
              to="/checkin"
              className="flex h-11 w-11 items-center justify-center rounded-md border border-accent/50 bg-accent/12 text-accent transition-colors hover:bg-accent/20"
              title="Vor Ort einchecken (QR-Code scannen)"
              aria-label="Vor Ort einchecken (QR-Code scannen)"
            >
              <QrCode className="h-5 w-5" />
            </Link>
          )}
        </div>
      </div>

      <MemberEventHero
        title={aktion.title}
        date={aktion.date}
        location={aktion.location}
        type={aktion.type}
        status={invitee.status}
        attendingCount={attendingCount}
        deadline={aktion.response_deadline}
        isPast={isPast}
      />

      {!isPast && (
        <Panel className="mt-4" label="Deine Rückmeldung" action={<Sticker tone={myStatus.tone} icon={myStatus.icon}>{myStatus.label}</Sticker>}>
          <RsvpControl current={invitee.status} onRespond={handleRsvp} maybeDisabled={maybeDisabled} />
          {invitee.status !== "no" && (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
              <span className="flex items-center gap-2 text-sm text-text-muted">
                <Users className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                Begleitpersonen
              </span>
              <div className="flex items-center gap-1">
                <IconButton icon={Minus} label="Eine Begleitperson weniger" variant="secondary" onClick={() => changeGuests(-1)} disabled={guestsCount === 0} />
                <span className="bc-number min-w-10 text-center text-2xl text-text" aria-live="polite">{guestsCount}</span>
                <IconButton icon={Plus} label="Eine Begleitperson mehr" variant="secondary" onClick={() => changeGuests(1)} disabled={guestsCount >= 10} />
              </div>
            </div>
          )}
        </Panel>
      )}

      <MemberEventTabs tabs={tabs} activeTab={activeTab} onSelect={setActiveTab} />

      {/* Übersicht: Warnung → worum geht's → wo → was ist zu erwarten */}
      {activeTab === "overview" && (
        <div className="space-y-4 pt-4">
          {weather?.day2 && (
            <HeatWarning tempMax={weather.day2.temp} tempMin={weather.day2.tempMin} rainProb={weather.day2.rainProb} location={aktion.location} variant="banner" />
          )}

          {aktion.description && (
            <Panel label="Worum geht's">
              <p className="whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-text-muted">{aktion.description}</p>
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
              <MapComponent location={aktion.location} latitude={aktion.latitude} longitude={aktion.longitude} height="h-52 sm:h-64" />
              <Button variant="secondary" icon={Calendar} block className="mt-3" onClick={() => generateVCalendar(aktion, window.location.href)}>
                In Kalender eintragen
              </Button>
            </Panel>
          )}

          {aktion.route_link && (
            <button
              onClick={() => {
                setActiveTab("route");
                if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="bc-panel flex w-full items-center gap-3 p-4 text-left transition-colors hover:border-border-strong"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[1.0625rem] font-bold text-text">Route & Höhenprofil</span>
                <span className="block text-sm text-text-dim">Die geplante Strecke dieser Aktion</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-text-dim" aria-hidden="true" />
            </button>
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

          {isPast && invitee.checked_in === 1 && !hasRated && (
            <Panel label="Feedback">
              <form onSubmit={handleSendRating} className="space-y-4">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-xl font-bold text-text">
                    <Star className="h-5 w-5 text-warning" aria-hidden="true" /> Wie war&rsquo;s?
                  </h2>
                  <p className="mt-1 text-sm text-text-dim">Dein Feedback hilft bei der Planung und bringt dir +10 XP.</p>
                </div>
                <div className="flex justify-center gap-1" role="group" aria-label="Bewertung">
                  {[1, 2, 3, 4, 5].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRatingStars(val)}
                      aria-label={`${val} von 5 Sternen`}
                      aria-pressed={val === ratingStars}
                      className="flex h-12 w-12 items-center justify-center rounded-md transition-transform hover:scale-110 active:scale-95"
                    >
                      <Star className={`h-8 w-8 ${val <= ratingStars ? "fill-warning text-warning" : "text-text-dim/40"}`} strokeWidth={1.5} />
                    </button>
                  ))}
                </div>
                <Textarea
                  label="Kommentar (optional)"
                  value={ratingComment}
                  onChange={(e) => setRatingComment(e.target.value)}
                  placeholder="Was war gut, was können wir besser machen?"
                  rows={3}
                />
                <Button type="submit" block loading={submittingRating}>
                  Feedback senden
                </Button>
              </form>
            </Panel>
          )}

          {isPast && invitee.checked_in === 1 && hasRated && (
            <Panel tone="success" className="text-center">
              <Check className="mx-auto mb-2 h-8 w-8 text-success" aria-hidden="true" />
              <h2 className="font-display text-xl font-bold text-text">Danke für deine Bewertung!</h2>
              <p className="mt-1 text-sm text-text-dim">Dein Feedback fließt in die Planung der nächsten Aktionen ein.</p>
            </Panel>
          )}
        </div>
      )}

      {activeTab === "route" && aktion.route_link && (
        <div className="pt-4">
          <Panel label="Laufroute">
            <p className="mb-4 text-sm leading-relaxed text-text-dim">
              Die geplante Route mit Verlauf und Höhenprofil. Den Treffpunkt findest du in der Übersicht.
            </p>
            <RouteEmbed url={aktion.route_link} />
            <Button variant="ghost" icon={ArrowLeft} className="mt-3" onClick={() => setActiveTab("overview")}>
              Zur Übersicht
            </Button>
          </Panel>
        </div>
      )}

      {activeTab === "participants" && (
        <div className="pt-4">
          <Panel label="Wer ist dabei?" action={<Sticker tone="success">{attendingCount} dabei</Sticker>}>
            <ul className="divide-y divide-border">
              <li className="-mx-4 flex items-center gap-3 bg-accent/[0.06] px-4 py-3">
                <Avatar name={invitee.name_snapshot} avatarUrl={null} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-text">{invitee.name_snapshot} (Du)</span>
                <Sticker tone={myStatus.tone} icon={myStatus.icon}>{myStatus.label}</Sticker>
              </li>
              {participants.length === 0 ? (
                <li className="py-4 text-center text-sm text-text-dim">Noch keine Rückmeldungen von anderen.</li>
              ) : (
                participants.map((p: any, idx: number) => {
                  const st = rsvpMeta(p.status);
                  return (
                    <li key={idx} className="flex items-center gap-3 py-3">
                      <Avatar name={p.name} avatarUrl={null} size="sm" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">{p.name}</span>
                      {p.guests_count > 0 && <Sticker>+{p.guests_count}</Sticker>}
                      <Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>
                    </li>
                  );
                })
              )}
            </ul>
          </Panel>
        </div>
      )}

      {activeTab === "carpools" && (
        <div className="space-y-3 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-text">Fahrgemeinschaften</h2>
            {!isPast && (
              <Button size="sm" icon={Plus} onClick={() => setShowCarModal(true)}>
                Anbieten
              </Button>
            )}
          </div>

          {loadingCarpools ? (
            <div className="flex justify-center py-10" role="status" aria-label="Lade Fahrten">
              <Loader2 className="h-5 w-5 animate-spin text-text-dim" />
            </div>
          ) : carpools.length === 0 ? (
            <EmptyState icon={Car} title="Noch keine Fahrgemeinschaften" hint="Biete als Erste:r eine Mitfahrgelegenheit oder eine gemeinsame Zugfahrt an." />
          ) : (
            carpools.map((car) => {
              const isDriver = car.driver_person_id === invitee.person_id;
              const isPassenger = car.passengers?.some((p: any) => p.passenger_person_id === invitee.person_id);
              const occupiedSeats = car.passengers?.length || 0;
              const freeSeats = car.max_seats - occupiedSeats;
              const isTrain = car.transport_type === "train";
              return (
                <Panel key={car.id} bar={isTrain ? "info" : "accent"}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Avatar name={car.driver_name} avatarUrl={car.driver_avatar} size="sm" />
                        <span className="truncate text-sm font-bold text-text">{car.driver_name}</span>
                        {isDriver && <Sticker tone="accent">Du</Sticker>}
                        <Sticker tone={isTrain ? "info" : "neutral"} icon={isTrain ? TrainFront : Car}>{isTrain ? "Bahn" : "Auto"}</Sticker>
                      </div>
                      <p className="mt-2 text-sm text-text-muted">
                        <span className="font-semibold text-text">{isTrain ? "Abfahrt" : "Start"}:</span> {car.start_location} · {car.start_time}
                      </p>
                      {isTrain && car.train_number && <p className="mt-1 text-sm font-semibold text-info">Zug {car.train_number}</p>}
                      {car.notes && <p className="mt-1 text-sm text-text-dim">„{car.notes}“</p>}
                    </div>
                    {!isPast && !isDriver && (
                      isPassenger ? (
                        <Button size="sm" variant="secondary" onClick={() => handleLeaveCar(car.id)}>Austreten</Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => handleJoinCar(car.id)} disabled={freeSeats <= 0}>
                          {freeSeats <= 0 ? "Voll" : isTrain ? "Dazustoßen" : "Mitfahren"}
                        </Button>
                      )
                    )}
                    {!isPast && isDriver && (
                      <IconButton icon={Trash2} label="Fahrt löschen" variant="danger" onClick={() => setCarpoolToDelete(car.id)} />
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                    <span className="bc-label bc-label--plain mr-1">{freeSeats} von {car.max_seats} frei</span>
                    {Array.from({ length: car.max_seats }).map((_, idx) => {
                      const passenger = car.passengers?.[idx];
                      return passenger ? (
                        <Sticker key={idx} tone="success">{passenger.name}</Sticker>
                      ) : (
                        <Sticker key={idx}>Frei</Sticker>
                      );
                    })}
                  </div>
                </Panel>
              );
            })
          )}
        </div>
      )}

      {activeTab === "polls" && (
        <div className="space-y-3 pt-4">
          <h2 className="font-display text-xl font-bold text-text">Umfragen</h2>
          {polls.length === 0 ? (
            <EmptyState icon={Hourglass} title="Keine Umfragen" hint="Zu dieser Aktion läuft gerade keine Abstimmung." />
          ) : (
            polls.map((poll: any) => {
              const myVoteOpt = poll.options.find((opt: any) => opt.votes?.some((v: any) => v.id === invitee.person_id));
              const totalVotes = poll.options.reduce((sum: number, o: any) => sum + (o.vote_count || 0), 0);
              const closed = poll.is_closed === 1;
              return (
                <Panel key={poll.id} label="Umfrage" action={closed ? <Sticker>Geschlossen</Sticker> : undefined}>
                  <h3 className="font-display text-[1.0625rem] font-bold leading-snug text-text">{poll.question}</h3>
                  <div className="mt-3 space-y-1.5">
                    {poll.options.map((opt: any) => {
                      const isVoted = myVoteOpt?.id === opt.id;
                      const pct = totalVotes > 0 ? Math.round(((opt.vote_count || 0) / totalVotes) * 100) : 0;
                      return (
                        <button
                          key={opt.id}
                          disabled={closed || isPast}
                          onClick={() => handlePollVote(poll.id, opt.id)}
                          aria-pressed={isVoted}
                          className={`relative min-h-11 w-full overflow-hidden rounded-md border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
                            isVoted ? "border-accent/60" : "border-border hover:border-border-strong"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute inset-y-0 left-0 ${isVoted ? "bg-accent/15" : "bg-surface-elevated"}`}
                            style={{ width: `${pct}%` }}
                          />
                          <span className="relative flex items-center justify-between gap-3">
                            <span className={`flex items-center gap-1.5 text-sm ${isVoted ? "font-bold text-accent" : "font-semibold text-text"}`}>
                              {isVoted && <Check className="h-4 w-4" aria-hidden="true" />}
                              {opt.option_text}
                            </span>
                            <span className="shrink-0 text-xs font-semibold tabular-nums text-text-dim">
                              {opt.vote_count || 0} · {pct}%
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Panel>
              );
            })
          )}
        </div>
      )}

      {activeTab === "checklist" && (
        <div className="space-y-3 pt-4">
          <h2 className="font-display text-xl font-bold text-text">Was wird mitgebracht?</h2>
          {checklist.length === 0 ? (
            <EmptyState icon={ClipboardList} title="Packliste ist leer" hint="Die Orga hat noch nichts eingetragen, was mitgebracht werden soll." />
          ) : (
            <Panel label="Packliste" className="divide-y divide-border">
              {checklist.map((item: any) => {
                const isClaimedByMe = item.claimer_person_id === invitee.person_id;
                const claimed = !!item.claimer_person_id;
                return (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-sm font-bold ${claimed && !isClaimedByMe ? "text-text-dim line-through" : "text-text"}`}>{item.item_name}</span>
                        {item.quantity > 1 && <Sticker tone="accent">{item.quantity}×</Sticker>}
                      </div>
                      {item.notes && <p className="mt-0.5 text-sm text-text-dim">{item.notes}</p>}
                      {item.claimer_name && (
                        <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-success">
                          <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /> {isClaimedByMe ? "Bringst du mit" : `Bringt ${item.claimer_name} mit`}
                        </p>
                      )}
                    </div>
                    {!isPast && (
                      <Button
                        size="sm"
                        variant={isClaimedByMe ? "secondary" : "outline"}
                        onClick={() => handleChecklistClaim(item.id, claimed)}
                        disabled={claimed && !isClaimedByMe}
                        className="shrink-0"
                      >
                        {isClaimedByMe ? "Freigeben" : claimed ? "Vergeben" : "Mitbringen"}
                      </Button>
                    )}
                  </div>
                );
              })}
            </Panel>
          )}
        </div>
      )}

      {activeTab === "board" && (
        <div className="pt-4">
          <Panel label="Pinnwand der Aktion">
            <form onSubmit={handleSendMessage} className="flex items-end gap-2">
              <Input
                wrapperClassName="flex-1"
                aria-label="Nachricht"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder="Frage oder Absprache schreiben…"
                maxLength={500}
              />
              <IconButton
                type="submit"
                icon={Send}
                label="Nachricht senden"
                variant="primary"
                disabled={postingMessage || !newMessage.trim()}
              />
            </form>

            {messages.length === 0 ? (
              <EmptyState className="mt-4" compact icon={MessageSquare} title="Noch nichts geschrieben" hint="Stell hier Fragen zur Aktion oder sprich dich mit den anderen ab." />
            ) : (
              <ul className="mt-3 max-h-[500px] divide-y divide-border overflow-y-auto border-t border-border">
                {messages.map((msg: any) => {
                  const isMyMessage = msg.person_id === invitee.person_id;
                  return (
                    <li key={msg.id} className={`py-3 pl-3 ${msg.is_admin ? "border-l-[3px] border-accent" : "border-l-[3px] border-transparent"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-sm font-bold text-text">{msg.is_admin ? "Orga" : msg.person_name}</span>
                          {msg.is_admin && <Sticker tone="accent" solid>Orga</Sticker>}
                          <span className="text-xs tabular-nums text-text-dim">{format(parseISO(msg.created_at), "dd.MM. · HH:mm", { locale: de })}</span>
                        </div>
                        {isMyMessage && (
                          <IconButton icon={Trash2} label="Nachricht löschen" variant="danger" className="-my-2 -mr-2" onClick={() => handleDeleteMessage(msg.id)} />
                        )}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-text-muted">{msg.message}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {activeTab === "photos" && (
        <div className="pt-4">
          <Panel
            label="Fotogalerie"
            action={
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-3 font-display text-xs font-bold uppercase tracking-[0.06em] text-accent-foreground transition-colors hover:bg-accent-hover">
                {uploadingPhoto ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Camera className="h-4 w-4" aria-hidden="true" />}
                <span>{uploadingPhoto ? "Lädt…" : "Hochladen"}</span>
                <input type="file" accept="image/*" disabled={uploadingPhoto} onChange={handlePhotoUpload} className="sr-only" />
              </label>
            }
          >
            {loadingPhotos ? (
              <div className="flex justify-center py-10" role="status" aria-label="Lade Fotos">
                <Loader2 className="h-5 w-5 animate-spin text-text-dim" />
              </div>
            ) : photos.length === 0 ? (
              <EmptyState compact icon={Camera} title="Noch keine Fotos" hint="Lade das erste Bild dieser Aktion hoch." />
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {photos.map((photo) => (
                  <div key={photo.id} className="group relative aspect-square overflow-hidden rounded-md bg-surface-elevated">
                    <button type="button" onClick={() => setLightboxPhoto(photo)} className="block h-full w-full" aria-label={`Foto von ${photo.creator_name} öffnen`}>
                      <img src={photo.url} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    </button>
                    {/* Schrift auf Foto: bewusst Weiß auf dunklem Verlauf */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/85 to-transparent p-1.5 pt-6">
                      <span className="max-w-[70%] truncate text-xs font-semibold text-white">{photo.creator_name}</span>
                      {photo.is_own && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeletePhoto(photo.id);
                          }}
                          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-black/40 hover:text-white"
                          aria-label="Foto löschen"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* Fahrt anbieten */}
      <Sheet isOpen={showCarModal} onClose={() => setShowCarModal(false)} desktopCenter title="Fahrt anbieten">
        <form onSubmit={handleOfferCar} className="space-y-4 pb-1">
          <Tabs
            variant="segmented"
            label="Verkehrsmittel"
            items={carTabs}
            value={carForm.transport_type === "train" ? "train" : "car"}
            onChange={(v) => setCarForm({ ...carForm, transport_type: v, max_seats: v === "train" ? 5 : 4 })}
          />
          {carForm.transport_type === "train" && (
            <Input label="Zugnummer (optional)" value={carForm.train_number} onChange={(e) => setCarForm((f) => ({ ...f, train_number: e.target.value }))} placeholder="z. B. ICE 123" />
          )}
          <Input
            label={carForm.transport_type === "train" ? "Abfahrtsbahnhof" : "Startort"}
            required
            value={carForm.start_location}
            onChange={(e) => setCarForm((f) => ({ ...f, start_location: e.target.value }))}
            placeholder="z. B. Hauptbahnhof"
          />
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Input label="Abfahrtszeit" required value={carForm.start_time} onChange={(e) => setCarForm((f) => ({ ...f, start_time: e.target.value }))} placeholder="z. B. 17:30 Uhr" />
            <Input
              label={carForm.transport_type === "train" ? "Reisende" : "Plätze"}
              type="number"
              min={1}
              max={carForm.transport_type === "train" ? 50 : 8}
              required
              value={carForm.max_seats}
              onChange={(e) => setCarForm((f) => ({ ...f, max_seats: parseInt(e.target.value, 10) || 1 }))}
            />
          </div>
          <Input
            label="Zusatzinfos (optional)"
            value={carForm.notes}
            onChange={(e) => setCarForm((f) => ({ ...f, notes: e.target.value }))}
            placeholder={carForm.transport_type === "train" ? "z. B. Treffpunkt Gleis 3" : "z. B. Umweg über X möglich"}
          />
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setShowCarModal(false)}>
              Abbrechen
            </Button>
            <Button type="submit" icon={carForm.transport_type === "train" ? TrainFront : Car}>
              Fahrt anbieten
            </Button>
          </div>
        </form>
      </Sheet>

      {/* Rückmelde-Leiste über dem Dock, solange nichts beantwortet ist */}
      {showStickyRsvp && (
        <div className="fixed inset-x-0 bottom-[var(--app-dock-h)] z-40 border-t border-border-strong bg-surface-muted/95 px-[var(--page-gutter)] py-2 backdrop-blur-xl lg:bottom-0">
          <div className="mx-auto max-w-2xl">
            <p className="bc-label bc-label--plain mb-1.5 flex justify-center">Bist du dabei?</p>
            <RsvpControl current={invitee.status} onRespond={handleRsvp} maybeDisabled={maybeDisabled} compact />
          </div>
        </div>
      )}

      {showTransit && (
        <TransitPlanner
          isOpen={showTransit}
          onClose={() => setShowTransit(false)}
          destination={aktion.location}
          destinationName={aktion.meeting_point || aktion.location}
          eventStartTime={aktion.date}
        />
      )}

      {lightboxPhoto && (
        <PhotoLightbox
          photos={photos}
          initialPhotoId={lightboxPhoto.id}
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
        message="Möchtest du dein Foto wirklich löschen?"
        confirmLabel="Löschen"
        onConfirm={confirmDeletePhoto}
        onCancel={() => setPhotoToDelete(null)}
      />

      <ConfirmModal
        isOpen={carpoolToDelete !== null}
        title="Fahrt löschen"
        message="Möchtest du dein Mitfahrangebot wirklich löschen?"
        confirmLabel="Löschen"
        onConfirm={confirmDeleteCarpool}
        onCancel={() => setCarpoolToDelete(null)}
      />

      {declineDialog}
    </div>
  );
}
