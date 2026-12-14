import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  List,
  MapPin,
  Repeat,
  Users,
  Rss,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  formatDistanceToNow,
  isSameDay,
  isSameMonth,
  isToday,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { de } from 'date-fns/locale';
import { expandRecurringDates, isRecurrencePattern, RECURRENCE_LABELS, type RecurrencePattern } from '../lib/recurrence';
import { eventTypeMeta } from '../lib/eventTypeStyle';

import { usePushRefresh } from '../lib/pushEvents.ts';
import { CalendarSkeleton } from '../components/ui/Skeleton';
import PullToRefresh from '../components/ui/PullToRefresh';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Tabs from '../components/ui/Tabs';
import Sticker from '../components/ui/Sticker';
import DateBadge from '../components/ui/DateBadge';
import EmptyState from '../components/ui/EmptyState';
import IconButton from '../components/ui/IconButton';
import Button from '../components/ui/Button';
import { rsvpMeta } from '../lib/rsvpStatus';
import { eventTypeTone } from '../lib/eventTypeStyle';
import { cn, typesetTitle } from '../lib/utils';

interface CalendarEvent {
  id: number;
  title: string;
  date: string;
  location: string | null;
  type: string;
  description: string | null;
  participant_count: number;
  response_deadline: string | null;
  recurrence_pattern?: string | null;
  recurrence_until?: string | null;
  my_status?: string | null;
}

// C1: Zusage-Dot-Farben — grün = zugesagt, rot = abgesagt, grau = offen/unbekannt.
function statusDotClass(status: string | null | undefined, selected: boolean): string {
  if (status === 'yes') return selected ? 'bg-accent-foreground' : 'bg-success';
  if (status === 'no') return selected ? 'bg-accent-foreground' : 'bg-danger';
  return selected ? 'bg-accent-foreground' : 'bg-text-dim/50';
}

function getDeadlineInfo(deadline: string | null): { text: string; urgent: boolean; expired: boolean } | null {
  if (!deadline) return null;
  try {
    const now = new Date();
    const dl = new Date(deadline);
    const diffMs = dl.getTime() - now.getTime();
    if (diffMs < 0) return { text: 'Frist abgelaufen', urgent: true, expired: true };
    return {
      text: formatDistanceToNow(dl, { addSuffix: true, locale: de }),
      urgent: diffMs < 24 * 60 * 60 * 1000,
      expired: false,
    };
  } catch {
    return null;
  }
}

export default function CalendarPage() {
  const { currentUser } = useAuth();
  const syncToken = currentUser?.sync_token;
  const webcalUrl = typeof window !== 'undefined' && syncToken
    ? `${window.location.protocol === 'https:' ? 'webcal:' : 'http:'}//${window.location.host}/api/public/calendar/sync/${syncToken}.ics`
    : null;

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [eventExceptions, setEventExceptions] = useState<Map<number, string[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  // Mobile-first: die Woche ist die schnellste Orientierung; Agenda/Monat bleiben wählbar.
  const [viewMode, setViewMode] = useState<'agenda' | 'week' | 'month'>('week');
  const weekSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const navigate = useNavigate();

  const loadEvents = useCallback(async (): Promise<void> => {
    try {
      const response = await fetch('/api/calendar/events');
      if (!response.ok) throw new Error('Fehler');
      const data = await response.json();
      // API liefert seit Phase „Serien-Ausnahmen" eine geschachtelte
      // Struktur: { single, recurring }. Wir mergen sie und merken uns
      // exception-Daten pro recurring-Event für den Expand.
      const incomingRecurring = Array.isArray(data?.recurring) ? data.recurring : [];
      const exceptionDatesByEvent = new Map<number, string[]>();
      for (const ev of incomingRecurring) {
        if (Array.isArray(ev.exceptions)) {
          const cancelled = ev.exceptions
            .filter((ex: any) => ex?.kind === 'cancelled')
            .map((ex: any) => String(ex.exceptionDate));
          if (cancelled.length > 0) exceptionDatesByEvent.set(ev.id, cancelled);
        }
      }
      setEventExceptions(exceptionDatesByEvent);
      const flat = [
        ...(Array.isArray(data?.single) ? data.single : []),
        ...incomingRecurring,
      ];
      setEvents(flat);
    } catch {
      // Fehler werden im Offline-Cache aufgefangen — hier nur Loading beenden.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  // Bei Push im offenen Fenster still nachladen — neue Aktionen erscheinen
  // sofort, ohne Pull-to-Refresh.
  usePushRefresh(loadEvents);

  const goToday = () => {
    setCurrentMonth(new Date());
    setSelectedDate(null);
  };

  // Wiederkehrende Events (C4): Serien-Instanzen für den sichtbaren Zeitraum
  // erzeugen (Monatsraster inkl. Randwochen). Einmalige Events bleiben unverändert.
  const expandedEvents = useMemo(() => {
    const visibleStart = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 1 });
    const visibleEnd = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 1 });
    const out: CalendarEvent[] = [];
    for (const event of events) {
      if (event.recurrence_pattern && isRecurrencePattern(event.recurrence_pattern)) {
        const exceptionDates = eventExceptions.get(event.id) ?? null;
        for (const inst of expandRecurringDates({
          baseDate: event.date,
          pattern: event.recurrence_pattern,
          until: event.recurrence_until,
          rangeStart: visibleStart,
          rangeEnd: visibleEnd,
          exceptions: exceptionDates,
        })) {
          out.push({ ...event, date: inst.toISOString() });
        }
      } else {
        out.push(event);
      }
    }
    return out;
  }, [currentMonth, events, eventExceptions]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of expandedEvents) {
      try {
        const dayKey = format(parseISO(event.date), 'yyyy-MM-dd');
        map.set(dayKey, [...(map.get(dayKey) || []), event]);
      } catch {
        // Ignore malformed legacy dates instead of breaking the calendar.
      }
    }
    return map;
  }, [expandedEvents]);

  const getEventsForDay = (day: Date): CalendarEvent[] => {
    const dayEvents = eventsByDate.get(format(day, 'yyyy-MM-dd')) || [];
    return [...dayEvents].sort((a, b) => {
      const deadlineOrder = Number(!a.response_deadline) - Number(!b.response_deadline);
      return deadlineOrder || parseISO(a.date).getTime() - parseISO(b.date).getTime();
    });
  };

  const monthDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    return eachDayOfInterval({
      start: startOfWeek(monthStart, { weekStartsOn: 1 }),
      end: endOfWeek(monthEnd, { weekStartsOn: 1 }),
    });
  }, [currentMonth]);

  const weekDays = useMemo(() => {
    const anchor = selectedDate || currentMonth;
    const weekStart = startOfWeek(anchor, { weekStartsOn: 1 });
    return eachDayOfInterval({
      start: weekStart,
      end: endOfWeek(anchor, { weekStartsOn: 1 }),
    });
  }, [currentMonth, selectedDate]);

  const agendaEvents = useMemo(() => {
    if (selectedDate) return getEventsForDay(selectedDate);

    const now = new Date();
    const currentMonthEvents = expandedEvents
      .filter((event) => {
        try {
          return isSameMonth(parseISO(event.date), currentMonth);
        } catch {
          return false;
        }
      })
      .sort((a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime());

    const upcoming = currentMonthEvents.filter((event) => parseISO(event.date).getTime() >= now.getTime());
    return upcoming.length > 0 ? upcoming : currentMonthEvents;
  }, [currentMonth, expandedEvents, eventsByDate, selectedDate]);

  // C3: Navigation passt sich der Ansicht an — Monat ±1 Monat, Woche ±7 Tage.
  const changePeriod = (direction: 'prev' | 'next') => {
    if (viewMode === 'week') {
      const days = direction === 'prev' ? -7 : 7;
      setCurrentMonth((previous) => new Date(previous.getTime() + days * 24 * 60 * 60 * 1000));
    } else {
      setCurrentMonth((previous) => {
        const next = new Date(previous);
        next.setMonth(next.getMonth() + (direction === 'prev' ? -1 : 1));
        return next;
      });
    }
    setSelectedDate(null);
  };

  const handleWeekTouchStart = (event: React.TouchEvent) => {
    weekSwipeStartRef.current = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
    };
  };

  const handleWeekTouchEnd = (event: React.TouchEvent) => {
    const start = weekSwipeStartRef.current;
    weekSwipeStartRef.current = null;
    if (!start) return;

    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    // Nur dominante horizontale Gesten navigieren; vertikales Scrollen bleibt frei.
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    changePeriod(dx < 0 ? 'next' : 'prev');
  };

  // Woche des aktuellen Ankers (currentMonth bzw. gewählter Tag).
  const activeWeekDays = useMemo(() => {
    const anchor = selectedDate || currentMonth;
    const weekStart = startOfWeek(anchor, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: weekStart, end: endOfWeek(anchor, { weekStartsOn: 1 }) });
  }, [currentMonth, selectedDate]);

  const headerLabel =
    viewMode === 'week' ? (
      <>{format(activeWeekDays[0], 'dd.', { locale: de })} – {format(activeWeekDays[6], 'dd. MMM yyyy', { locale: de })}</>
    ) : (
      <>
        {format(currentMonth, 'MMMM', { locale: de })}
        <span className="ml-1.5 font-bold text-text-dim">{format(currentMonth, 'yyyy')}</span>
      </>
    );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl">
        <CalendarSkeleton />
      </div>
    );
  }

  const todayEventsCount = getEventsForDay(new Date()).length;
  const dayNames = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const viewTabs = [
    { id: 'agenda', label: 'Agenda', icon: List },
    { id: 'week', label: 'Woche', icon: CalendarIcon },
    { id: 'month', label: 'Monat', icon: LayoutGrid },
  ];

  const chipTone = (ev: CalendarEvent) =>
    ev.my_status === 'yes' ? 'bg-success text-on-success' : ev.my_status === 'no' ? 'bg-danger/20 text-danger' : 'bg-surface-elevated text-text-muted';

  return (
    <PullToRefresh onRefresh={loadEvents}>
      <div className="mx-auto max-w-6xl">
        <PageHeader
          title="Kalender"
          subtitle={`${expandedEvents.filter((e) => isSameMonth(parseISO(e.date), currentMonth)).length} Termine im ${format(currentMonth, 'MMMM', { locale: de })} · ${todayEventsCount} heute`}
          actions={
            <>
              {webcalUrl && (
                <a
                  href={webcalUrl}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border-strong bg-surface-muted px-3 text-sm font-semibold text-text-muted transition-colors hover:text-text"
                  title="Live-Abo für deinen Handy-Kalender (Apple, Google, Outlook)"
                >
                  <Rss className="h-4 w-4 text-accent" aria-hidden="true" /> Kalender abonnieren
                </a>
              )}
              <Button size="sm" variant="outline" icon={CalendarIcon} onClick={goToday}>
                Heute
              </Button>
            </>
          }
        />

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <Panel padding="md">
              <div className="flex items-center justify-between gap-2">
                <IconButton icon={ChevronLeft} label="Vorheriger Zeitraum" onClick={() => changePeriod('prev')} />
                <h2 className="font-display text-lg font-bold text-text">{headerLabel}</h2>
                <IconButton icon={ChevronRight} label="Nächster Zeitraum" onClick={() => changePeriod('next')} />
              </div>
              <Tabs
                variant="segmented"
                label="Kalenderansicht"
                items={viewTabs}
                value={viewMode}
                onChange={(v) => setViewMode(v as 'agenda' | 'week' | 'month')}
                className="mt-2"
              />

              {/* Tages-Leiste nur in der Agenda – Woche und Monat zeigen die Tage selbst */}
              {viewMode === 'agenda' && (
                <div className="mt-3 grid grid-cols-7 gap-1">
                  {weekDays.map((day) => {
                    const dayEvents = getEventsForDay(day);
                    const selected = selectedDate ? isSameDay(selectedDate, day) : isToday(day);
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => setSelectedDate(selectedDate && isSameDay(selectedDate, day) ? null : day)}
                        aria-label={format(day, 'EEEE, dd. MMMM yyyy', { locale: de })}
                        aria-pressed={selected}
                        className={cn(
                          'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-md transition-colors active:scale-95',
                          selected ? 'bg-accent text-accent-foreground' : 'text-text-muted hover:bg-surface-elevated hover:text-text',
                          !isSameMonth(day, currentMonth) && !selected && 'text-text-dim',
                        )}
                      >
                        <span className="font-display text-micro font-bold uppercase">{format(day, 'EEEEEE', { locale: de })}</span>
                        <span className="bc-number text-lg">{format(day, 'd')}</span>
                        <span className={cn('h-1.5 w-1.5 rounded-full', dayEvents.length > 0 ? (selected ? 'bg-accent-foreground' : 'bg-accent') : 'bg-transparent')} />
                      </button>
                    );
                  })}
                </div>
              )}
            </Panel>

            {viewMode === 'week' && (
              <section
                className="mt-4 touch-pan-y"
                aria-label="Wochenansicht"
                data-no-swipe
                onTouchStart={handleWeekTouchStart}
                onTouchEnd={handleWeekTouchEnd}
              >
                <div className="mb-2 grid grid-cols-7" aria-hidden="true">
                  {dayNames.map((day) => (
                    <div key={day} className="py-1 text-center text-xs font-semibold text-text-dim">
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border">
                  {activeWeekDays.map((day) => {
                    const dayEvents = getEventsForDay(day);
                    const selected = selectedDate ? isSameDay(selectedDate, day) : isToday(day);
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        // Nur eine echte Auswahl hebt sich auf – „heute“ ist ohne Auswahl
                        // nur hervorgehoben (sonst passierte beim Tipp auf heute nichts).
                        onClick={() => setSelectedDate(selectedDate && isSameDay(selectedDate, day) ? null : day)}
                        aria-label={`${format(day, 'EEEE, dd. MMMM yyyy', { locale: de })}${dayEvents.length ? `, ${dayEvents.length} Termin${dayEvents.length > 1 ? 'e' : ''}` : ''}`}
                        className={cn(
                          'flex min-h-28 min-w-0 flex-col gap-1 p-1 text-left transition-colors hover:bg-surface-elevated sm:p-2',
                          selected ? 'bg-accent/15' : isToday(day) ? 'bg-accent/[0.06]' : 'bg-surface-muted',
                        )}
                      >
                        <span className={cn('text-center bc-number text-base', selected || isToday(day) ? 'text-accent' : 'text-text')}>
                          {format(day, 'd')}
                        </span>
                        <span className="flex flex-col gap-0.5">
                          {dayEvents.slice(0, 3).map((ev, i) => (
                            <span
                              key={`${ev.id}-${ev.date}-${i}`}
                              className={cn('rounded-xs px-1 py-0.5 text-center font-display text-micro font-bold tabular-nums', chipTone(ev))}
                              title={ev.title}
                            >
                              {format(parseISO(ev.date), 'HH:mm')}
                            </span>
                          ))}
                          {dayEvents.length > 3 && (
                            <span className="text-center font-display text-micro font-bold text-text-dim">+{dayEvents.length - 3}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-center text-xs text-text-dim">Wischen für die nächste Woche · Tag antippen für Details</p>
              </section>
            )}

            {viewMode === 'month' && (
              <section className="mt-4" aria-label="Monatsansicht">
                <div className="mb-2 grid grid-cols-7" aria-hidden="true">
                  {dayNames.map((day) => (
                    <div key={day} className="py-1 text-center text-xs font-semibold text-text-dim">
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border">
                  {monthDays.map((day) => {
                    const dayEvents = getEventsForDay(day);
                    const selected = !!selectedDate && isSameDay(day, selectedDate);
                    const inMonth = isSameMonth(day, currentMonth);
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => setSelectedDate(selected ? null : day)}
                        aria-label={format(day, 'EEEE, dd. MMMM yyyy', { locale: de })}
                        className={cn(
                          'relative flex min-h-12 flex-col items-center justify-center gap-1 transition-colors',
                          selected ? 'bg-accent text-accent-foreground' : isToday(day) ? 'bg-accent/10 text-accent' : 'bg-surface-muted text-text hover:bg-surface-elevated',
                          !inMonth && !selected && 'text-text-dim',
                        )}
                      >
                        <span className="bc-number text-sm">{format(day, 'd')}</span>
                        <span className="flex h-1.5 items-center gap-0.5">
                          {dayEvents.slice(0, 3).map((ev, i) => (
                            <span key={`${ev.id}-${ev.date}-${i}`} title={ev.title} className={`h-1.5 w-1.5 rounded-full ${statusDotClass(ev.my_status, selected)}`} />
                          ))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          <section className="min-w-0" aria-labelledby="agenda-title">
            <div className="mb-3 flex min-h-11 items-end justify-between gap-3">
              <div>
                <p className="bc-label">{selectedDate ? format(selectedDate, 'dd. MMMM', { locale: de }) : 'Ab heute'}</p>
                <h2 id="agenda-title" className="mt-1 font-display text-xl font-bold text-text">
                  {selectedDate ? format(selectedDate, 'EEEE', { locale: de }) : 'Nächste Termine'}
                </h2>
              </div>
              {selectedDate && (
                <Button size="sm" variant="ghost" icon={List} onClick={() => setSelectedDate(null)}>
                  Alle Termine
                </Button>
              )}
            </div>

            {agendaEvents.length === 0 ? (
              <EmptyState icon={CalendarIcon} title="Keine Termine" hint="Für diesen Zeitraum ist nichts geplant." />
            ) : (
              <Panel padding="none" className="divide-y divide-border overflow-hidden">
                {agendaEvents.map((event, index) => {
                  const eventDate = parseISO(event.date);
                  const deadline = getDeadlineInfo(event.response_deadline);
                  const typeMeta = eventTypeMeta(event.type);
                  const status = rsvpMeta(event.my_status);
                  return (
                    <button
                      key={`${event.id}-${event.date}-${index}`}
                      type="button"
                      onClick={() => navigate(`/events/${event.id}`)}
                      className="flex w-full items-start gap-3 rounded-lg p-4 text-left transition-colors hover:bg-surface-elevated"
                    >
                      <DateBadge date={eventDate} size="md" highlight={index === 0 && !selectedDate} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-[1.0625rem] font-bold leading-snug text-text">{typesetTitle(event.title)}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-text-dim">
                          <span className="flex items-center gap-1 tabular-nums">
                            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {format(eventDate, 'HH:mm')} Uhr
                          </span>
                          {event.location && (
                            <span className="flex min-w-0 max-w-full items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{event.location}</span>
                            </span>
                          )}
                          <span className="flex items-center gap-1 tabular-nums">
                            <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {event.participant_count}
                          </span>
                        </span>
                        <span className="mt-2 flex flex-wrap gap-1.5">
                          <Sticker tone={eventTypeTone(event.type)}>{typeMeta.label}</Sticker>
                          {event.recurrence_pattern && isRecurrencePattern(event.recurrence_pattern) && (
                            <Sticker icon={Repeat}>{RECURRENCE_LABELS[event.recurrence_pattern as RecurrencePattern]}</Sticker>
                          )}
                          {event.my_status && <Sticker tone={status.tone} icon={status.icon}>{status.label}</Sticker>}
                          {deadline && (
                            <Sticker tone={deadline.expired || deadline.urgent ? 'danger' : 'warning'} icon={Clock}>
                              Frist {deadline.text}
                            </Sticker>
                          )}
                        </span>
                      </span>
                      <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-text-dim" aria-hidden="true" />
                    </button>
                  );
                })}
              </Panel>
            )}
          </section>
        </div>
      </div>
    </PullToRefresh>
  );
}
