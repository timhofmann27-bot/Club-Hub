import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  User, Check, Camera, ShieldCheck, ArrowLeft, QrCode, Link2, ChevronRight, RefreshCw,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import toast from 'react-hot-toast';
import Avatar from '../components/Avatar';
import ProfileBanner from '../components/ProfileBanner';
import Panel from '../components/ui/Panel';
import PageHeader from '../components/ui/PageHeader';
import Button, { ButtonLink } from '../components/ui/Button';
import Sticker from '../components/ui/Sticker';
import Tabs from '../components/ui/Tabs';
import EmptyState from '../components/ui/EmptyState';
import { Input } from '../components/ui/Field';
import { useAuth } from '../contexts/AuthContext';
import { respondRsvp } from '../lib/offlineRsvp';
import { useDeclineReason } from '../hooks/useDeclineReason.tsx';
import { normalizeRsvpStatus, rsvpMeta, type StatusTone } from '../lib/rsvpStatus';
import { PageSkeleton } from '../components/ui/Skeleton';
import { haptics } from '../lib/haptics';
import { cn } from '../lib/utils';
import type { InvitationWithEvent } from '../types';
import type { LeaderboardEntry } from '../components/profile/Leaderboard';
import {
  putProfile, resizeImageToDataUrl, RANK_TONE, RELEVANT_WINDOW_MS,
  type Profile, type ProfileTab,
} from '../components/profile/profileData';
import { OtherProfileOverview, OwnProfileOverview } from '../components/profile/ProfileOverviewTab';
import ProfileAchievementsTab from '../components/profile/ProfileAchievementsTab';
import ProfileEventsTab from '../components/profile/ProfileEventsTab';
import ProfileEditTab from '../components/profile/ProfileEditTab';

/**
 * Profil = wer ich bin (für Mitglieder und Admins gleich): Kopf mit Bild,
 * Level, Guthaben und Visitenkarte, darunter die Reiter Übersicht | Erfolge |
 * Aktionen | Ändern. Fremde Profile (/profil/:id) zeigen nur Übersicht + Erfolge.
 */
export default function MemberProfile() {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { id: routeId } = useParams<{ id: string }>();
  const isOther = !!routeId;
  const targetId = routeId ? parseInt(routeId, 10) : null;
  const fileRef = useRef<HTMLInputElement>(null);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Vorübergehender Fehler (z. B. 429 API-Limit, Server weg) – kein Logout.
  const [loadError, setLoadError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [tab, setTab] = useState<ProfileTab>('overview');

  const [avatarSaving, setAvatarSaving] = useState(false);
  // E1: Profil-Visitenkarte — QR zeigt den Profil-Link
  const [showQr, setShowQr] = useState(false);
  const [qrCopied, setQrCopied] = useState(false);

  // Aktionen + Rangliste (nur eigenes Profil)
  const [myEvents, setMyEvents] = useState<InvitationWithEvent[]>([]);
  const { askReason: askDeclineReason, dialog: declineDialog } = useDeclineReason();
  const [eventsLoading, setEventsLoading] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);


  // ── Profile laden ──────────────────────────────────────────────
  // Das Tages-Guthaben-Popup zeigt nur noch das Dashboard (vorher doppelt).
  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setNotFound(false);
    setLoadError(false);
    setProfile(null);
    setTab('overview');
    const url = isOther && targetId ? `/api/public/profile/${targetId}` : '/api/public/profile';
    fetch(url, { signal: ctrl.signal, credentials: 'include' })
      .then(res => {
        if (res.status === 404) { setNotFound(true); throw new Error('not_found'); }
        if (res.status === 401 || res.status === 403) throw new Error('unauthorized');
        if (!res.ok) throw new Error('temporary');
        return res.json();
      })
      .then((data: Profile) => {
        if (ctrl.signal.aborted) return;
        setProfile(data);
        setLoading(false);
      })
      .catch((e) => {
        if (e?.name === 'AbortError') return;
        if (e?.message === 'not_found') { setLoading(false); return; }
        if (e?.message === 'unauthorized') { navigate('/login'); return; }
        setLoadError(true);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [navigate, isOther, targetId, reloadTick]);

  // ── Eigene Einladungen ──────────────────────────────────────────
  // Nachgesendete Offline-Antworten (jt-offline-rsvp-synced) stoßen ein
  // stilles Neuladen an, damit die Status wieder dem Server entsprechen.
  const [rsvpSyncTick, setRsvpSyncTick] = useState(0);
  useEffect(() => {
    const onSynced = () => setRsvpSyncTick((t) => t + 1);
    window.addEventListener('jt-offline-rsvp-synced', onSynced);
    return () => window.removeEventListener('jt-offline-rsvp-synced', onSynced);
  }, []);

  useEffect(() => {
    if (isOther) return;
    const ctrl = new AbortController();
    setEventsLoading(true);
    // /api/public/dashboard liefert direkt ein Array von Einladungen
    // (früher wurde hier `data.invitations` gelesen → Liste war immer leer).
    fetch('/api/public/dashboard', { signal: ctrl.signal, credentials: 'include' })
      .then(r => (r.ok ? r.json() : []))
      .then((data: unknown) => {
        if (ctrl.signal.aborted) return;
        const invs = Array.isArray(data) ? (data as InvitationWithEvent[]) : [];
        setMyEvents(invs);
      })
      .catch((e) => { if (e?.name !== 'AbortError') setMyEvents([]); })
      .finally(() => { if (!ctrl.signal.aborted) setEventsLoading(false); });
    return () => ctrl.abort();
  }, [isOther, rsvpSyncTick]);

  // Rangliste (seit Broadcast 2.0 im eigenen Profil statt auf dem Dashboard)
  useEffect(() => {
    if (isOther) return;
    const ctrl = new AbortController();
    fetch('/api/public/leaderboard', { signal: ctrl.signal, credentials: 'include' })
      .then(r => (r.ok ? r.json() : []))
      .then((data: unknown) => {
        if (!ctrl.signal.aborted) setLeaderboard(Array.isArray(data) ? (data as LeaderboardEntry[]) : []);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [isOther]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast.error('Datei ist zu groß (max. 8 MB)'); return; }
    if (!file.type.startsWith('image/')) { toast.error('Bitte wähle eine Bilddatei aus'); return; }
    try {
      setAvatarSaving(true);
      const dataUrl = await resizeImageToDataUrl(file, 320);
      await saveAvatar(dataUrl);
    } catch {
      toast.error('Bild konnte nicht verarbeitet werden');
    } finally {
      setAvatarSaving(false);
    }
    e.target.value = '';
  };

  const saveAvatar = async (url: string | null) => {
    if (!profile) return;
    setAvatarSaving(true);
    try {
      await putProfile({ name: profile.name, username: profile.username, avatar_url: url });
      setProfile(prev => prev ? { ...prev, avatar_url: url } : prev);
      toast.success(url ? 'Profilbild gespeichert' : 'Profilbild entfernt');
    } catch (e: any) {
      toast.error(e.message || 'Fehler beim Speichern');
    } finally {
      setAvatarSaving(false);
    }
  };

  // Rückmeldung aus dem Aktionen-Tab — mit Offline-Fallback: ohne Netz landet
  // die Antwort in der Queue und wird später still nachgesendet.
  const handleRespond = async (token: string, status: 'yes' | 'no' | 'maybe') => {
    // Regel: Absage nur mit Grund. Abbrechen = keine Änderung.
    let comment: string | null = null;
    if (status === 'no') {
      comment = await askDeclineReason(myEvents.find((e) => e.token === token)?.title);
      if (!comment) return;
    }
    haptics.success();
    const result = await respondRsvp(token, { status, comment });

    if (result.ok === true) {
      setMyEvents(prev => prev.map(e => e.token === token ? { ...e, status } : e));
      toast.success(`Gespeichert: ${rsvpMeta(status).label}`);
      return;
    }

    if ('queued' in result) {
      // Optimistisch lokal setzen — der Sync-Refresh holt den Serverstand nach.
      setMyEvents(prev => prev.map(e => e.token === token ? { ...e, status } : e));
      toast('Offline gespeichert – wird synchronisiert, sobald du online bist', { duration: 4000 });
      return;
    }

    toast.error(result.error || 'Rückmeldung fehlgeschlagen');
  };

  const copyText = async (text: string, success: string) => {
    try {
      await navigator.clipboard.writeText(text);
      haptics.success();
      toast.success(success);
      return true;
    } catch {
      toast.error('Link konnte nicht kopiert werden');
      return false;
    }
  };

  // ── Loading / Not-Found ─────────────────────────────────────────
  if (loading) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageSkeleton />
      </div>
    );
  }

  if (loadError && !profile) {
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-sm items-center">
        <Panel className="w-full">
          <EmptyState
            icon={RefreshCw}
            title="Profil konnte nicht geladen werden"
            hint="Gerade zu viele Anfragen oder keine Verbindung. Bitte kurz warten."
            action={<Button variant="primary" icon={RefreshCw} onClick={() => setReloadTick((t) => t + 1)}>Erneut laden</Button>}
          />
        </Panel>
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-sm items-center">
        <Panel className="w-full">
          <EmptyState
            icon={User}
            title={notFound ? 'Mitglied nicht gefunden' : 'Nicht eingeloggt'}
            hint={notFound ? 'Dieses Mitglied existiert nicht oder wurde gelöscht.' : 'Bitte melde dich an.'}
            action={
              notFound ? (
                <ButtonLink to="/persons" variant="primary">Zur Mitgliederliste</ButtonLink>
              ) : (
                <ButtonLink to="/login" variant="primary">Zum Login</ButtonLink>
              )
            }
          />
        </Panel>
      </div>
    );
  }

  const xp = profile.xp || 0;
  const currentLevel = Math.floor(xp / 100) + 1;
  const xpInCurrentLevel = xp % 100;
  const now = Date.now();
  const relevantEvents = myEvents
    .filter(e => new Date(e.date).getTime() > now - RELEVANT_WINDOW_MS)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const pendingEvents = relevantEvents.filter(e => normalizeRsvpStatus(e.status) === 'pending');
  const answeredEvents = relevantEvents.filter(e => normalizeRsvpStatus(e.status) !== 'pending');
  const myId = profile.id ?? currentUser?.id ?? null;
  const rankTone: StatusTone = profile.rank ? RANK_TONE[profile.rank.title] ?? 'neutral' : 'neutral';
  const rankTitle = profile.rank?.title === 'GefÃ¤hrte' ? 'Gefährte' : profile.rank?.title;

  const shareId = isOther ? targetId : myId;
  const shareUrl = shareId ? `${window.location.origin}/profil/${shareId}` : `${window.location.origin}/profil`;
  const qrSrc = shareId ? `/api/public/profile-qr?id=${shareId}` : '/api/public/profile-qr';

  const tabItems = [
    { id: 'overview', label: 'Übersicht' },
    { id: 'achievements', label: 'Erfolge' },
    ...(!isOther ? [
      { id: 'events', label: 'Aktionen', count: pendingEvents.length },
      { id: 'settings', label: 'Ändern' },
    ] : []),
  ];

  // ── Render ──────────────────────────────────────────────────────
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {isOther && (
        <Button variant="ghost" size="sm" icon={ArrowLeft} className="-mb-2 -ml-3" onClick={() => navigate(-1)}>
          Zurück
        </Button>
      )}
      <PageHeader
        eyebrow={isOther ? 'Mitglied' : 'Dein Konto'}
        title={isOther ? profile.name : 'Mein Profil'}
        className="mb-1"
      />

      {/* Calling-Card als Banner (Kontrastschicht im Banner selbst) */}
      {profile.equipped_calling_card && (
        <ProfileBanner profile={profile} eyebrow={isOther ? 'Profilbanner' : 'Dein Profilbanner'} />
      )}

      {/* ── Hero ─────────────────────────────────────────────────── */}
      <Panel padding="none" className="overflow-hidden">
        <div className="flex items-center gap-4 p-4">
          {isOther ? (
            <Avatar name={profile.name} avatarUrl={profile.avatar_url} size="xl" className="h-20 w-20 shrink-0 text-2xl" />
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={avatarSaving}
              aria-label="Profilbild ändern"
              className="group relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Avatar name={profile.name} avatarUrl={profile.avatar_url} size="xl" className="h-20 w-20 text-2xl" />
              <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-surface-muted bg-accent text-accent-foreground">
                {avatarSaving ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent-foreground/40 border-t-accent-foreground" />
                ) : (
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </span>
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-xl font-bold leading-tight text-text">{profile.name}</p>
            {profile.username && <p className="truncate text-sm text-text-dim">@{profile.username}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {rankTitle && <Sticker tone={rankTone} icon={ShieldCheck}>{rankTitle}</Sticker>}
              {profile.equipped_title && <Sticker tone="accent">{profile.equipped_title}</Sticker>}
            </div>
          </div>
        </div>

        {!isOther && (
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
        )}

        {/* Level / XP */}
        <div className="border-t border-border px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-display text-micro font-bold uppercase tracking-[0.12em] text-text-dim">
              Level <span className="bc-number ml-1 text-base text-text">{currentLevel}</span>
            </span>
            <span className="text-xs tabular-nums text-text-dim">{xpInCurrentLevel} / 100 XP</span>
          </div>
          <div
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated"
            role="progressbar"
            aria-label="Fortschritt zum nächsten Level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={xpInCurrentLevel}
          >
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${xpInCurrentLevel}%` }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
              className="h-full rounded-full bg-accent"
            />
          </div>
        </div>

        {/* E1: Visitenkarte — Profil-QR (kodiert /profil/:id, teilbar per Screenshot/Link) */}
        <div className="border-t border-border">
          <button
            type="button"
            onClick={() => setShowQr(v => !v)}
            aria-expanded={showQr}
            className="flex min-h-12 w-full items-center justify-between gap-2 px-4 font-display text-xs font-bold uppercase tracking-[0.08em] text-text-muted transition-colors hover:text-text"
          >
            <span className="flex items-center gap-2">
              <QrCode className="h-4 w-4" aria-hidden="true" />
              Visitenkarte (QR-Code)
            </span>
            <ChevronRight className={cn('h-4 w-4 transition-transform', showQr && 'rotate-90')} aria-hidden="true" />
          </button>
          <AnimatePresence initial={false}>
            {showQr && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="flex flex-col items-center gap-3 px-4 pb-4">
                  <img
                    src={qrSrc}
                    alt={`QR-Code für das Profil von ${profile.name}`}
                    className="h-44 w-44 rounded-md bg-[#f6f0e6] p-2"
                  />
                  <p className="max-w-xs text-center text-sm leading-relaxed text-text-dim">
                    Scannen, um das Profil von <strong className="text-text">{profile.name}</strong> zu öffnen – oder den Link teilen:
                  </p>
                  <div className="flex w-full items-end gap-2">
                    <Input
                      readOnly
                      value={shareUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Profil-Link"
                      wrapperClassName="min-w-0 flex-1"
                      className="text-text-muted"
                    />
                    <Button
                      variant="outline"
                      icon={qrCopied ? Check : Link2}
                      onClick={async () => {
                        if (await copyText(shareUrl, 'Profil-Link kopiert')) {
                          setQrCopied(true);
                          setTimeout(() => setQrCopied(false), 2000);
                        }
                      }}
                    >
                      {qrCopied ? 'Kopiert' : 'Kopieren'}
                    </Button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Panel>

      {/* ── Tabs ─────────────────────────────────────────────────── */}
      <div className="sticky top-[var(--app-header-h)] z-30 -mx-[var(--page-gutter)] bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
        <Tabs
          items={tabItems}
          value={tab}
          onChange={(id) => setTab(id as ProfileTab)}
          label="Profilbereiche"
          idPrefix="profil"
          swipeable
          variant="underline"
          fill
        />
      </div>

      <div role="tabpanel" id={`profil-panel-${tab}`} aria-labelledby={`profil-tab-${tab}`} className="space-y-4">
        {tab === 'overview' && isOther && <OtherProfileOverview profile={profile} />}
        {tab === 'overview' && !isOther && (
          <OwnProfileOverview
            profile={profile}
            pendingCount={pendingEvents.length}
            leaderboard={leaderboard}
            myId={myId}
            onGoTo={setTab}
          />
        )}
        {tab === 'achievements' && <ProfileAchievementsTab profile={profile} />}
        {tab === 'events' && !isOther && (
          <ProfileEventsTab
            pending={pendingEvents}
            answered={answeredEvents}
            loading={eventsLoading && myEvents.length === 0}
            onRespond={handleRespond}
          />
        )}
        {tab === 'settings' && !isOther && (
          <ProfileEditTab
            profile={profile}
            onSaved={(fields) => setProfile((prev) => (prev ? { ...prev, ...fields } : prev))}
            avatarSaving={avatarSaving}
            onRemoveAvatar={() => saveAvatar(null)}
          />
        )}
      </div>

      {declineDialog}
    </div>
  );
}
