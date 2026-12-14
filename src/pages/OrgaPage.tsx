import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import {
  AlertCircle, Archive, ArchiveRestore, Calendar, ChevronRight, Clock, Download, Edit2, MapPin, Plus, Repeat, Trash2, Users,
} from 'lucide-react';
import ActionMenu from '../components/ui/ActionMenu';
import Panel from '../components/ui/Panel';
import PageHeader from '../components/ui/PageHeader';
import Button, { ButtonLink } from '../components/ui/Button';
import IconButton from '../components/ui/IconButton';
import Sticker from '../components/ui/Sticker';
import DateBadge from '../components/ui/DateBadge';
import Countdown from '../components/ui/Countdown';
import Scoreboard from '../components/ui/Scoreboard';
import EmptyState from '../components/ui/EmptyState';
import { PageSkeleton } from '../components/ui/Skeleton';
import ConfirmModal from '../components/ConfirmModal';
import DatePollsAdminPanel from '../components/admin/DatePollsAdminPanel';
import EventFormSheet, { EVENTS_CHANGED_EVENT } from '../components/admin/EventFormSheet';
import SuggestionsPanel from '../components/orga/SuggestionsPanel';
import RecentResponsesPanel from '../components/orga/RecentResponsesPanel';
import CollapsibleEventList from '../components/orga/CollapsibleEventList';
import StatsSection, { type OrgaStats } from '../components/orga/StatsSection';
import { eventTypeLabel, eventTypeTone } from '../lib/eventTypeStyle';
import { typesetTitle } from '../lib/utils';
import { downloadCSV, formatStatsForCSV } from '../lib/export';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { loadAdminDashboardCache, saveAdminDashboardCache } from '../lib/offlineDashboard';

async function ensureOk(res: Response) {
  if (res.status === 401 || res.status === 403) throw new Error('Keine Admin-Berechtigung');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Fehler');
  }
}

/**
 * Orga-Übersicht (/orga, nur Admins): Vorschläge, Kennzahlen, alle Aktionen,
 * Terminumfragen, letzte Rückmeldungen, Archiv und Statistik an einem Ort.
 * Offline wird der letzte Stand aus dem Cache gezeigt.
 */
export default function OrgaPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [aktionen, setAktionen] = useState<any[]>([]);
  const [stats, setStats] = useState<OrgaStats | null>(null);
  const [recentResponses, setRecentResponses] = useState<any[]>([]);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [usingCached, setUsingCached] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    let networkFailed = false;
    const fetchJson = async (url: string) => {
      try {
        const res = await fetch(url, { signal });
        return res.ok ? await res.json() : null;
      } catch (e: any) {
        if (e?.name !== 'AbortError') networkFailed = true;
        return null;
      }
    };
    const [eventsData, statsData, rspData, suggData] = await Promise.all([
      fetchJson('/api/admin/events'),
      fetchJson('/api/admin/stats'),
      fetchJson('/api/admin/recent-responses'),
      fetchJson('/api/admin/events/suggestions'),
    ]);
    if (signal?.aborted) return;
    if (eventsData != null) {
      setAktionen(eventsData);
      setStats(statsData ?? null);
      setRecentResponses(rspData ?? []);
      setSuggestions(suggData ?? []);
      setUsingCached(false);
      saveAdminDashboardCache({
        savedAt: new Date().toISOString(),
        aktionen: eventsData,
        stats: statsData ?? null,
        recentResponses: rspData ?? [],
        suggestions: suggData ?? [],
      });
    } else if (networkFailed) {
      const cached = loadAdminDashboardCache();
      if (cached) {
        setAktionen(cached.aktionen);
        setStats(cached.stats);
        setRecentResponses(cached.recentResponses);
        setSuggestions(cached.suggestions);
        setUsingCached(true);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  // Neue Aktion über den globalen Knopf angelegt → Liste auffrischen.
  useEffect(() => {
    const onChanged = () => { void load(); };
    window.addEventListener(EVENTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(EVENTS_CHANGED_EVENT, onChanged);
  }, [load]);

  // Deep-Link aus Benachrichtigungen: /orga#vorschlaege
  useEffect(() => {
    if (loading || !location.hash) return;
    const id = window.setTimeout(() => {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
    return () => window.clearTimeout(id);
  }, [loading, location.hash]);

  const archiveAction = useAsyncAction(
    async (id: number, archived: boolean) =>
      ensureOk(await fetch(`/api/admin/events/${id}/archive`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_archived: !archived }),
      })),
    { successMessage: (_r, archived) => (archived ? 'Wiederhergestellt' : 'Archiviert'), onSuccess: () => { void load(); } },
  );
  const deleteAction = useAsyncAction(
    async (id: number) => ensureOk(await fetch(`/api/admin/events/${id}`, { method: 'DELETE' })),
    { successMessage: 'Gelöscht', onSuccess: () => { setDeleteId(null); void load(); } },
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageSkeleton />
      </div>
    );
  }

  const now = new Date();
  const upcoming = aktionen.filter((e) => !e.is_archived && new Date(e.date) >= now).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const past = aktionen.filter((e) => !e.is_archived && new Date(e.date) < now).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const archived = aktionen.filter((e) => e.is_archived);
  const deadlines = (stats as any)?.upcoming_deadlines?.length ?? 0;
  const lowAttendance = (stats as any)?.low_attendance_events?.length ?? 0;
  const responseRate = Number((stats as any)?.response_rate ?? 0);
  const next = upcoming[0];
  const newEvent = () => navigate('/orga?new=event');

  const menuFor = (akt: any) => (
    <ActionMenu
      triggerLabel={`Optionen für ${akt.title}`}
      triggerTitle="Optionen"
      items={[
        { label: 'Bearbeiten', icon: Edit2, onClick: () => setEditing(akt) },
        {
          label: akt.is_archived ? 'Wiederherstellen' : 'Archivieren',
          icon: Archive,
          disabled: archiveAction.pending,
          onClick: () => archiveAction.run(akt.id, !!akt.is_archived),
        },
        { label: 'Löschen', icon: Trash2, danger: true, onClick: () => setDeleteId(akt.id) },
      ]}
    />
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader
        eyebrow="Verwaltung"
        title="Orga-Übersicht"
        subtitle={`${upcoming.length} kommende · ${(stats as any)?.total_events || aktionen.length} gesamt`}
        className="mb-1"
        actions={
          <>
            <Button size="sm" icon={Plus} onClick={newEvent}>
              Neu
            </Button>
            <IconButton icon={Download} label="Statistik als CSV exportieren" onClick={() => downloadCSV(formatStatsForCSV(stats), 'aktionen.csv')} />
          </>
        }
      />

      {usingCached && (
        <Panel tone="warning" padding="sm">
          <button onClick={() => window.location.reload()} className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-warning">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Offline – letzter Stand angezeigt. Tippen zum Aktualisieren.
          </button>
        </Panel>
      )}

      {stats && (
        <Scoreboard
          items={[
            {
              label: 'Zusagen',
              value: `${responseRate}%`,
              tone: responseRate >= 50 ? 'success' : 'warning',
              hint: `${(stats as any).yes_total ?? 0} von ${(stats as any).invites_total ?? 0}`,
            },
            { label: 'Fristen', value: deadlines, tone: deadlines > 0 ? 'warning' : 'neutral', hint: 'in 7 Tagen' },
            { label: 'Unter 50 %', value: lowAttendance, tone: lowAttendance > 0 ? 'danger' : 'neutral', hint: 'Aktionen' },
          ]}
        />
      )}

      <SuggestionsPanel
        suggestions={suggestions}
        onApproved={() => { void load(); }}
        onRejected={() => { void load(); }}
      />

      {next ? (
        <Panel as="article" label="Nächste Aktion" bar="accent" action={menuFor(next)}>
          <Link to={`/events/${next.id}`} className="group flex items-start gap-3">
            <DateBadge date={parseISO(next.date)} size="lg" highlight />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Sticker tone={eventTypeTone(next.type)}>{eventTypeLabel(next.type)}</Sticker>
                {next.recurrence_pattern && <Sticker icon={Repeat}>Serie</Sticker>}
              </div>
              <h2 className="mt-1.5 font-display text-xl font-bold leading-tight text-text transition-colors group-hover:text-accent">{typesetTitle(next.title)}</h2>
              <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-text-muted">
                <span className="flex items-center gap-1 tabular-nums"><Clock className="h-4 w-4 text-text-dim" aria-hidden="true" />{format(parseISO(next.date), 'EEE, d. MMM · HH:mm', { locale: de })}</span>
                {next.location && <span className="flex min-w-0 items-center gap-1"><MapPin className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" /><span className="truncate">{next.location}</span></span>}
              </p>
            </div>
          </Link>
          <Countdown target={next.date} className="mt-4" />
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
            <span className="flex items-center gap-1.5 text-sm text-text-muted">
              <Users className="h-4 w-4 text-success" aria-hidden="true" />
              <strong className="text-text">{next.yes_count || 0}</strong> Zusagen
            </span>
            <ButtonLink to={`/events/${next.id}`} variant="secondary" size="sm" iconRight={ChevronRight}>
              Verwalten
            </ButtonLink>
          </div>
        </Panel>
      ) : (
        <Panel>
          <EmptyState
            icon={Calendar}
            title="Keine kommenden Aktionen"
            hint="Plane die nächste Aktion – Einladungen gehen automatisch raus."
            action={<Button icon={Plus} onClick={newEvent}>Neue Aktion</Button>}
          />
        </Panel>
      )}

      {upcoming.length > 1 && (
        <Panel label="Danach" action={<span className="text-xs tabular-nums text-text-dim">{upcoming.length - 1}</span>}>
          <ul className="divide-y divide-border">
            {upcoming.slice(1).map((akt) => (
              <li key={akt.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <Link to={`/events/${akt.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
                  <DateBadge date={parseISO(akt.date)} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[1.0625rem] font-bold text-text transition-colors group-hover:text-accent">{typesetTitle(akt.title)}</p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-x-2 text-sm text-text-dim">
                      <span className="shrink-0 tabular-nums">{format(parseISO(akt.date), 'HH:mm')} Uhr</span>
                      {akt.location && <span className="truncate">· {akt.location}</span>}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Sticker tone={eventTypeTone(akt.type)}>{eventTypeLabel(akt.type)}</Sticker>
                      {akt.recurrence_pattern && <Sticker icon={Repeat}>Serie</Sticker>}
                      {akt.yes_count > 0 && <Sticker tone="success" icon={Users}>{akt.yes_count}</Sticker>}
                    </div>
                  </div>
                </Link>
                {menuFor(akt)}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <DatePollsAdminPanel onEventCreated={() => { void load(); }} />

      <RecentResponsesPanel responses={recentResponses} />

      <CollapsibleEventList title="Vergangen" events={past} meta={(akt) => `${akt.yes_count || 0} dabei`} />

      <CollapsibleEventList
        title="Archiv"
        events={archived}
        action={(akt) => (
          <IconButton
            icon={ArchiveRestore}
            label={`${akt.title} wiederherstellen`}
            disabled={archiveAction.pending}
            onClick={() => archiveAction.run(akt.id, !!akt.is_archived)}
          />
        )}
      />

      {stats && <StatsSection stats={stats} />}

      <EventFormSheet isOpen={editing !== null} event={editing} onClose={() => setEditing(null)} onSaved={() => { void load(); }} />

      <ConfirmModal
        isOpen={deleteId !== null}
        title="Aktion löschen"
        message="Bist du sicher? Alle damit verbundenen Daten werden gelöscht."
        confirmLabel={deleteAction.pending ? 'Löscht …' : 'Löschen'}
        onConfirm={() => { if (deleteId) deleteAction.run(deleteId); }}
        onCancel={() => { if (!deleteAction.pending) setDeleteId(null); }}
      />
    </div>
  );
}
