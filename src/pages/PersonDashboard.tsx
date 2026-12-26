import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle,
  ChevronDown,
  AlertCircle,
  CalendarPlus,
  UserCircle,
  TrendingUp,
  Flame,
  Star,
  Pin,
  RefreshCw,
} from 'lucide-react';
import { format, parseISO, getHours, isSameDay } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import TransitPlanner from '../components/TransitPlanner';
import { fetchWeather, WeatherData } from '../lib/weather';
import toast from 'react-hot-toast';
import { useIsAdmin } from '../contexts/AuthContext';
import { saveDashboardCache, loadDashboardCache } from '../lib/offlineDashboard';
import { respondRsvp } from '../lib/offlineRsvp';
import { submitWrite } from '../lib/offlineWrites.ts';
import { usePushRefresh } from '../lib/pushEvents.ts';
import PullToRefresh from '../components/ui/PullToRefresh';
import { haptics } from '../lib/haptics';
import { useRsvpUndo } from '../hooks/useRsvpUndo.tsx';
import { useDeclineReason } from '../hooks/useDeclineReason.tsx';
import { eventTypeLabel } from '../lib/eventTypeStyle';
import { updateAppBadge } from '../lib/appBadge.ts';
import { rsvpMeta } from '../lib/rsvpStatus';
import { isEventLive } from '../lib/eventTiming';
import Panel from '../components/ui/Panel';
import Sticker from '../components/ui/Sticker';
import Scoreboard from '../components/ui/Scoreboard';
import EmptyState from '../components/ui/EmptyState';
import Button, { ButtonLink } from '../components/ui/Button';

import DashboardHeader from '../components/dashboard/DashboardHeader.tsx';
import TodayEventsCard from '../components/dashboard/TodayEventsCard.tsx';
import DatePollsWidget from '../components/dashboard/DatePollsWidget.tsx';
import LevelCard from '../components/dashboard/LevelCard.tsx';
import NextActionCard from '../components/dashboard/NextActionCard.tsx';
import RsvpRow, { eventHref } from '../components/dashboard/RsvpRow.tsx';
import SuggestEventModal from '../components/dashboard/SuggestEventModal.tsx';
import AchievementUnlockModal from '../components/dashboard/AchievementUnlockModal.tsx';

import type {
  InvitationWithEvent,
  DatePoll,
  DatePollOption,
  EventStatus,
  ProfileData,
} from '../types';

export default function PersonDashboard() {
  const [user, setUser] = useState<ProfileData | null>(null);
  const [invitations, setInvitations] = useState<InvitationWithEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPersonRecord, setHasPersonRecord] = useState(true);
  const [transitAktion, setTransitAktion] = useState<InvitationWithEvent | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [datePolls, setDatePolls] = useState<DatePoll[]>([]);
  const [initialError, setInitialError] = useState<string | null>(null);
  const [floatingXPs, setFloatingXPs] = useState<{ id: number; x: number; y: number }[]>([]);
  const [newAchievements, setNewAchievements] = useState<any[]>([]);
  const [showAchievementModal, setShowAchievementModal] = useState(false);
  const [activeAchievement, setActiveAchievement] = useState<any | null>(null);
  const [showSuggestModal, setShowSuggestModal] = useState(false);
  const [usingCached, setUsingCached] = useState(false);
  const isAdmin = useIsAdmin();

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const { showUndoToast } = useRsvpUndo();
  const { askReason: askDeclineReason, dialog: declineDialog } = useDeclineReason();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadDashboardData = useCallback(async (silent = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    if (!silent) setLoading(true);
    setInitialError(null);
    let profileOk = true;

    const applyCached = () => {
      const cached = loadDashboardCache();
      if (!cached) return false;
      setUser(cached.user);
      setInvitations(cached.invitations);
      setDatePolls(cached.datePolls);
      setUsingCached(true);
      return true;
    };

    try {
      if (mountedRef.current && !silent) setUser(null);
      const profileRes = await fetch('/api/public/profile', { signal: ctrl.signal, credentials: 'include' });
      if (!profileRes.ok) {
        if (mountedRef.current) {
          setHasPersonRecord(false);
          profileOk = false;
        }
        return;
      }
      const data: ProfileData = await profileRes.json();
      if (!mountedRef.current || ctrl.signal.aborted) return;
      setUser(data);
      setHasPersonRecord(true);
      setUsingCached(false);

      const [invRes, pollRes, achRes] = await Promise.allSettled([
        fetch('/api/public/dashboard', { signal: ctrl.signal, credentials: 'include' }),
        fetch('/api/public/date-polls', { signal: ctrl.signal, credentials: 'include' }),
        fetch('/api/public/achievements/new', { signal: ctrl.signal, credentials: 'include' }),
      ]);

      if (!mountedRef.current || ctrl.signal.aborted) return;

      const invData: InvitationWithEvent[] =
        invRes.status === 'fulfilled' && invRes.value.ok ? await invRes.value.json() : [];
      const pollData: DatePoll[] =
        pollRes.status === 'fulfilled' && pollRes.value.ok ? await pollRes.value.json() : [];

      setInvitations(invData);
      setDatePolls(pollData);

      // PWA App Badge aktualisieren
      const pendingCount = invData.filter((i) => i.status === 'pending' && new Date(i.date) >= new Date()).length;
      updateAppBadge(pendingCount);

      if (achRes.status === 'fulfilled' && achRes.value.ok) {
        const achList = await achRes.value.json();
        setNewAchievements(achList);
        if (achList.length > 0) {
          setActiveAchievement(achList[0]);
          setShowAchievementModal(true);
        }
      }

      saveDashboardCache({
        savedAt: new Date().toISOString(),
        user: data,
        invitations: invData,
        datePolls: pollData,
        penalties: [],
      });

      const allFailed = [invRes, pollRes].every((r) => r.status === 'rejected');
      if (allFailed && profileOk) {
        setInitialError('Einladungen konnten nicht geladen werden.');
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      if (mountedRef.current) {
        if (e?.message?.includes('Failed to fetch')) {
          if (!applyCached()) {
            setHasPersonRecord(false);
          }
        } else {
          setInitialError(e?.message || 'Unbekannter Fehler');
        }
      }
    } finally {
      if (mountedRef.current && !silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const handleRefresh = useCallback(async () => {
    await loadDashboardData();
  }, [loadDashboardData]);

  usePushRefresh(() => { loadDashboardData(true); });

  useEffect(() => {
    const onSynced = () => loadDashboardData(true);
    window.addEventListener('jt-offline-rsvp-synced', onSynced);
    return () => window.removeEventListener('jt-offline-rsvp-synced', onSynced);
  }, [loadDashboardData]);

  useEffect(() => {
    if (invitations.length === 0) {
      setWeather(null);
      return;
    }
    // Wetter genau für die Aktion, unter der es angezeigt wird (nextUp).
    const next = invitations
      .filter((i) => new Date(i.date) >= new Date())
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0];
    if (!next || !next.location) {
      setWeather(null);
      return;
    }
    let cancelled = false;
    fetchWeather(next.location, next.date)
      .then((w) => {
        if (!cancelled && mountedRef.current) setWeather(w);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [invitations]);

  const handleSwipeRSVP = async (token: string, status: EventStatus) => {
    // Regel: Absage nur mit Grund. Abbrechen = keine Änderung.
    let comment: string | null = null;
    if (status === 'no') {
      comment = await askDeclineReason(invitations.find((i) => i.token === token)?.title);
      if (!comment) return;
    }
    haptics.success();
    const previousStatus = invitations.find((i) => i.token === token)?.status;
    setInvitations((prev) =>
      prev.map((i) => (i.token === token ? { ...i, status } : i))
    );

    const result = await respondRsvp(token, { status, comment });

    if (result.ok === true) {
      const label = `Gespeichert: ${rsvpMeta(status).label}`;

      showUndoToast({
        token,
        label,
        previousStatus,
        onUndone: (restored) => {
          const revertTo = restored as EventStatus;
          setInvitations((prev) =>
            prev.map((i) => (i.token === token ? { ...i, status: revertTo } : i))
          );
        },
        onUndoFailed: () => {
          setInvitations((prev) =>
            prev.map((i) => (i.token === token ? { ...i, status } : i))
          );
        },
      });

      const newId = Date.now();
      setFloatingXPs((prev) => [...prev, { id: newId, x: window.innerWidth / 2, y: window.innerHeight / 2 }]);
      return;
    }

    if ('queued' in result) {
      toast('Offline gespeichert – wird synchronisiert, sobald du online bist', { duration: 4000 });
      return;
    }

    if (previousStatus) {
      setInvitations((prev) =>
        prev.map((i) => (i.token === token ? { ...i, status: previousStatus } : i))
      );
    }
    toast.error(result.error || 'Fehler beim Speichern');
  };

  const handleVote = async (pollId: number, optionId: number, status: 'yes' | 'no') => {
    haptics.lightClick();
    const poll = datePolls.find((p) => p.id === pollId);
    if (!poll) return;

    const snapshot = datePolls;

    setDatePolls((prev) =>
      prev.map((p) => {
        if (p.id !== pollId) return p;
        return {
          ...p,
          options: p.options.map((o) => {
            if (o.id !== optionId) return o;
            const oldVote = o.my_vote;
            let yesDiff = status === 'yes' ? 1 : 0;
            let maybeDiff = 0;
            let noDiff = status === 'no' ? 1 : 0;
            if (oldVote === 'yes') yesDiff--;
            if (oldVote === 'maybe') maybeDiff--;
            if (oldVote === 'no') noDiff--;
            return {
              ...o,
              my_vote: status,
              yes_count: Math.max(0, o.yes_count + yesDiff),
              maybe_count: Math.max(0, o.maybe_count + maybeDiff),
              no_count: Math.max(0, o.no_count + noDiff),
            } as DatePollOption;
          }),
        };
      })
    );

    const votes = poll.options
      .map((opt) => {
        if (opt.id === optionId) return { option_id: opt.id, vote_status: status };
        return { option_id: opt.id, vote_status: opt.my_vote || 'pending' };
      })
      // Alte Vielleicht-Stimmen nicht bei jeder anderen Stimmabgabe erneut senden.
      .filter((v) => v.vote_status === 'yes' || v.vote_status === 'no');

    if (!votes.some((v) => v.option_id === optionId)) {
      votes.push({ option_id: optionId, vote_status: status });
    }

    const result = await submitWrite({
      id: `datePoll:${pollId}`,
      url: `/api/public/date-polls/${pollId}/vote`,
      body: { votes },
      queuedAt: new Date().toISOString(),
    });
    if (result.status === 'ok') {
      haptics.success();
      toast.success('Stimme gespeichert');
    } else if (result.status === 'queued') {
      haptics.success();
      toast.success('Offline – Stimme wird nachgereicht');
    } else {
      setDatePolls(snapshot);
      haptics.error();
      toast.error('Fehler bei der Abstimmung');
    }
  };

  const handleCloseAchievement = async () => {
    if (!activeAchievement) return;
    try {
      await fetch('/api/public/achievements/seen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ achievementId: activeAchievement.id }),
      });
    } catch (err) {
      console.error('Failed to mark achievement as seen', err);
    }
    const remaining = newAchievements.filter((a) => a.id !== activeAchievement.id);
    setNewAchievements(remaining);
    if (remaining.length > 0) {
      setActiveAchievement(remaining[0]);
    } else {
      setShowAchievementModal(false);
      setActiveAchievement(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-4" role="status" aria-label="Lade Übersicht">
        <div className="h-4 w-40 animate-pulse rounded-xs bg-surface-elevated" />
        <div className="h-9 w-64 animate-pulse rounded-md bg-surface-elevated" />
        <div className="h-9 animate-pulse rounded-md bg-surface-muted" />
        <div className="h-56 animate-pulse rounded-lg bg-surface-muted" />
        <div className="h-32 animate-pulse rounded-lg bg-surface-muted" />
      </div>
    );
  }

  if (initialError && invitations.length === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          icon={AlertCircle}
          title="Übersicht konnte nicht geladen werden"
          hint={initialError}
          action={<Button icon={RefreshCw} onClick={() => loadDashboardData()}>Erneut versuchen</Button>}
        />
      </div>
    );
  }

  if (!hasPersonRecord) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="sr-only">Übersicht</h1>
        <EmptyState icon={Calendar} title="Keine persönliche Übersicht" hint="Dein Konto ist nicht mit einer Person verknüpft." />
      </div>
    );
  }

  const now = new Date();
  const upcoming = invitations
    .filter((i) => new Date(i.date) >= now || isEventLive(i.date, now))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const nextUp = upcoming[0];
  const past = invitations
    .filter((i) => new Date(i.date) < now && !isEventLive(i.date, now))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const pending = upcoming.filter((i) => i.status === 'pending' && i.id !== nextUp?.id);
  const programme = upcoming.filter((i) => i.status !== 'pending' && i.id !== nextUp?.id);
  const todayInvites = upcoming.filter((i) => isSameDay(parseISO(i.date), now));
  const openCount = upcoming.filter((i) => i.status === 'pending').length;

  const totalInvited = invitations.length;
  const totalYes = invitations.filter((i) => i.status === 'yes').length;
  const pct = totalInvited > 0 ? Math.round((totalYes / totalInvited) * 100) : 0;
  let streak = 0;
  for (const inv of past) {
    if (inv.status === 'yes') streak++;
    else break;
  }
  const typeBreak: Record<string, number> = {};
  invitations.forEach((inv) => {
    // Die API liefert den Typ als `type` (vorher fälschlich `event_type`
    // gelesen → Lieblingstyp war immer „Event").
    const t = inv.type || 'event';
    typeBreak[t] = (typeBreak[t] || 0) + (inv.status === 'yes' ? 1 : 0);
  });
  const favEntry = Object.entries(typeBreak).sort((a, b) => b[1] - a[1])[0];
  const favType = favEntry && favEntry[1] > 0 ? favEntry[0] : null;

  const greeting = (() => {
    const h = getHours(new Date());
    if (h < 6) return 'Gute Nacht';
    if (h < 12) return 'Guten Morgen';
    if (h < 18) return 'Guten Tag';
    return 'Guten Abend';
  })();

  const scoreItems = [
    { label: 'Beteiligung', value: `${pct}%`, tone: 'accent' as const, icon: TrendingUp },
    { label: 'Termine', value: totalInvited, icon: Calendar },
    { label: 'In Folge', value: streak, icon: Flame },
    { label: 'Lieblingstyp', value: favType ? eventTypeLabel(favType) : '—', icon: Star },
  ];

  return (
    <PullToRefresh onRefresh={handleRefresh}>
      <div className="mx-auto max-w-6xl space-y-6">
        <DashboardHeader
          user={user}
          greetingText={greeting}
        />

        {usingCached && (
          <button
            onClick={() => loadDashboardData()}
            className="flex min-h-11 w-full items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 text-left text-sm font-semibold text-warning"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Offline – letzter Stand. Tippen zum Aktualisieren.
          </button>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            {nextUp ? (
              <NextActionCard inv={nextUp} weather={weather} onRespond={handleSwipeRSVP} onRoute={setTransitAktion} />
            ) : (
              <EmptyState
                icon={Calendar}
                title="Keine Einladungen"
                hint="Sobald du zu einem Termin eingeladen wirst, erscheint er hier."
                action={<ButtonLink to="/pinnwand" variant="secondary" icon={Pin}>Zur Pinnwand</ButtonLink>}
              />
            )}

            <TodayEventsCard events={todayInvites.filter((i) => i.id !== nextUp?.id)} />

            {pending.length > 0 && (
              <section aria-labelledby="open-rsvps-title" className="space-y-3">
                <h2 id="open-rsvps-title" className="flex items-baseline gap-2 font-display text-xl font-bold text-text">
                  <span className="bc-number text-accent">{pending.length}</span>
                  {pending.length === 1 ? 'Rückmeldung offen' : 'Rückmeldungen offen'}
                </h2>
                <Panel className="divide-y divide-border">
                  {pending.map((inv) => (
                    <RsvpRow key={inv.id} inv={inv} onRespond={handleSwipeRSVP} onRoute={setTransitAktion} />
                  ))}
                </Panel>
              </section>
            )}

            {programme.length > 0 && (
              <section aria-labelledby="programme-title" className="space-y-3">
                <h2 id="programme-title" className="font-display text-xl font-bold text-text">Programm</h2>
                <Panel className="divide-y divide-border">
                  {programme.map((inv) => (
                    <RsvpRow key={inv.id} inv={inv} onRoute={setTransitAktion} />
                  ))}
                </Panel>
              </section>
            )}

            {past.length > 0 && (
              <section>
                <button
                  onClick={() => setShowPast(!showPast)}
                  className="flex min-h-11 items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.06em] text-text-dim transition-colors hover:text-text"
                  aria-expanded={showPast}
                >
                  Vergangene
                  <Sticker>{past.length}</Sticker>
                  <ChevronDown className={`h-4 w-4 transition-transform ${showPast ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                <AnimatePresence>
                  {showPast && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                      <Panel padding="none" className="mt-2 divide-y divide-border">
                        {past.map((inv) => {
                          const status = rsvpMeta(inv.status);
                          return (
                            <Link
                              key={inv.id}
                              to={eventHref(inv)}
                              className="group flex min-h-12 items-center gap-3 px-4 py-2 transition-colors hover:bg-surface-elevated"
                            >
                              <span className="w-16 shrink-0 font-display text-sm font-bold tabular-nums text-text-dim">
                                {format(parseISO(inv.date), 'dd.MM.yy')}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-sm text-text-muted group-hover:text-text">{inv.title}</span>
                              <Sticker tone={status.tone}>{status.label}</Sticker>
                            </Link>
                          );
                        })}
                      </Panel>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>
            )}
          </div>

          <div className="min-w-0 space-y-6">
            {(totalInvited > 0 || typeof user?.xp === 'number') && (
              <section aria-labelledby="stats-title" className="space-y-3">
                <h2 id="stats-title" className="font-display text-xl font-bold text-text">Deine Bilanz</h2>
                {totalInvited > 0 && <Scoreboard items={scoreItems} />}
                {typeof user?.xp === 'number' && <LevelCard xp={user.xp} />}
              </section>
            )}

            <DatePollsWidget polls={datePolls} onVote={handleVote} />

            <div className="grid grid-cols-2 gap-2">
              <ButtonLink to="/profil" variant="secondary" icon={UserCircle}>
                Mein Profil
              </ButtonLink>
              <Button
                variant="secondary"
                icon={CalendarPlus}
                onClick={() => {
                  haptics.lightClick();
                  setShowSuggestModal(true);
                }}
              >
                Vorschlagen
              </Button>
            </div>
          </div>
        </div>

        <TransitPlanner
          isOpen={transitAktion !== null}
          onClose={() => setTransitAktion(null)}
          destination={transitAktion?.location}
          destinationName={transitAktion?.meeting_point || transitAktion?.location}
          eventStartTime={transitAktion?.date}
        />

        {!isAdmin && pending.length === 0 && openCount === 0 && (
          <motion.button
            type="button"
            onClick={() => {
              haptics.lightClick();
              setShowSuggestModal(true);
            }}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.4 }}
            whileTap={{ scale: 0.95 }}
            aria-label="Termin vorschlagen"
            title="Termin vorschlagen"
            className="fixed bottom-[calc(var(--app-dock-h)+0.75rem)] right-4 z-[45] lg:bottom-10 lg:right-10"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-accent text-accent-foreground shadow-glow transition-colors hover:bg-accent-hover">
              <CalendarPlus className="h-6 w-6" strokeWidth={2.5} />
            </span>
          </motion.button>
        )}

        <AnimatePresence>
          {floatingXPs.map((xp) => (
            <motion.div
              key={xp.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: -140 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.1, ease: 'easeOut' }}
              onAnimationComplete={() => {
                setFloatingXPs((prev) => prev.filter((item) => item.id !== xp.id));
              }}
              className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center"
              style={{ top: '62%' }}
            >
              <Sticker tone="success" solid icon={CheckCircle}>Gespeichert</Sticker>
            </motion.div>
          ))}
        </AnimatePresence>

        <AchievementUnlockModal isOpen={showAchievementModal} achievement={activeAchievement} onClose={handleCloseAchievement} />

        <SuggestEventModal
          isOpen={showSuggestModal}
          onClose={() => setShowSuggestModal(false)}
          onSuccess={(xpAward) => {
            if (typeof user?.xp === 'number') {
              setUser({ ...user, xp: user.xp + xpAward });
            }
          }}
        />

        {declineDialog}
      </div>
    </PullToRefresh>
  );
}
