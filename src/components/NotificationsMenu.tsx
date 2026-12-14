import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellRing, CheckCheck, Pin, BarChart2, Calendar, Info, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { CountBadge } from './ui/IconButton';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';
import { NOTIFICATIONS_OPEN_EVENT } from '../lib/keyboardShortcuts.tsx';
import { usePushRefresh } from '../lib/pushEvents.ts';

/** Gruppiert Benachrichtigungen nach Datum: Heute / Gestern / Diese Woche / Älter. */
function groupLabel(date: string): string {
  const d = parseISO(date);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startYesterday = new Date(startToday);
  startYesterday.setDate(startYesterday.getDate() - 1);
  if (d >= startToday) return 'Heute';
  if (d >= startYesterday) return 'Gestern';
  if (d.getTime() >= startToday.getTime() - 6 * 86400000) return 'Diese Woche';
  return 'Älter';
}

const GROUP_ORDER = ['Heute', 'Gestern', 'Diese Woche', 'Älter'];

function notifIcon(notif: any) {
  const t = (notif.title || '').toLowerCase();
  const m = (notif.message || '').toLowerCase();
  if (t.includes('umfrage') || m.includes('umfrage'))
    return { icon: BarChart2, tone: 'border-warning/35 bg-warning/12 text-warning' };
  if (t.includes('einladung') || m.includes('eingeladen') || m.includes('event'))
    return { icon: Calendar, tone: 'border-accent/35 bg-accent/12 text-accent' };
  if (t.includes('beitrag') || m.includes('pinnwand') || m.includes('beitrag'))
    return { icon: Pin, tone: 'border-border-strong bg-surface-elevated text-text-muted' };
  return { icon: Info, tone: 'border-border bg-surface-elevated text-text-dim' };
}

interface NotificationsMenuProps {
  apiPrefix: string;
}

export default function NotificationsMenu({ apiPrefix }: NotificationsMenuProps) {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();

  const fetchNotifications = async () => {
    try {
      const res = await fetch(`${apiPrefix}/notifications`);
      if (res.ok) {
        const contentType = res.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          setNotifications(await res.json());
        }
      }
    } catch (e: any) {
      if (e.name !== 'TypeError' && e.message !== 'Failed to fetch') {
        console.error('Failed to fetch notifications', e);
      }
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000); // Poll every 30s
    return () => clearInterval(interval);
  }, [apiPrefix]);

  // Kommt ein Push an, während die App offen ist, sofort nachladen statt
  // auf den 30s-Poll zu warten.
  usePushRefresh(fetchNotifications);

  useEffect(() => {
    const onOpenRequest = () => setIsOpen(true);
    window.addEventListener(NOTIFICATIONS_OPEN_EVENT, onOpenRequest as EventListener);
    return () => window.removeEventListener(NOTIFICATIONS_OPEN_EVENT, onOpenRequest as EventListener);
  }, []);

  // Escape schließt; Seite darunter scrollt nicht mit
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsOpen(false); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  const unreadCount = notifications.filter(n => !n.is_read).length;

  const handleRead = async (id: number, link?: string) => {
    try {
      await fetch(`${apiPrefix}/notifications/${id}/read`, { method: 'PUT' });
      setNotifications(notifications.map(n => n.id === id ? { ...n, is_read: 1 } : n));
      if (link) {
        setIsOpen(false);
        navigate(link);
      }
    } catch (e) {
      console.error('Failed to mark as read', e);
    }
  };

  const handleReadAll = async () => {
    try {
      await fetch(`${apiPrefix}/notifications/read-all`, { method: 'PUT' });
      setNotifications(notifications.map(n => ({ ...n, is_read: 1 })));
    } catch (e) {
      console.error('Failed to mark all as read', e);
    }
  };

  const renderMessage = (message: string) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = message.split(urlRegex);
    return parts.map((part, i) => {
      if (part.match(urlRegex)) {
        return <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-accent underline hover:text-accent-hover">{part}</a>;
      }
      return part;
    });
  };

  const panel = (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-[100] bg-black/60"
            aria-hidden="true"
          />
          <motion.div
            key="panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notifications-title"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="fixed inset-y-0 right-0 z-[100] flex w-full flex-col border-l border-border-strong bg-surface-muted pt-safe shadow-overlay sm:w-[400px]"
          >
            <div className="flex min-h-16 items-center justify-between gap-3 border-b border-border px-4">
              <div className="min-w-0">
                <p className="bc-label">Meldungen</p>
                <h2 id="notifications-title" className="mt-0.5 font-display text-lg font-bold text-text">Benachrichtigungen</h2>
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    onClick={handleReadAll}
                    className="flex min-h-11 items-center gap-1.5 rounded-md px-2.5 font-display text-micro font-bold uppercase tracking-[0.1em] text-text-dim transition-colors hover:bg-surface-elevated hover:text-text"
                  >
                    <CheckCheck className="h-4 w-4" aria-hidden="true" />
                    Alle gelesen
                  </button>
                )}
                <button
                  onClick={() => setIsOpen(false)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text active:scale-95"
                  aria-label="Benachrichtigungen schließen"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-safe">
              {notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-8 py-16 text-center">
                  <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-md border border-border bg-surface-elevated text-text-dim">
                    <Bell className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <p className="font-display text-base font-bold text-text">Alles ruhig</p>
                  <p className="mt-1 text-sm text-text-dim">Keine Benachrichtigungen vorhanden.</p>
                </div>
              ) : (
                (() => {
                  const groups: Record<string, any[]> = {};
                  for (const n of notifications) {
                    const label = groupLabel(n.created_at);
                    (groups[label] ||= []).push(n);
                  }
                  return GROUP_ORDER.filter((g) => groups[g]?.length).map((label) => (
                    <div key={label}>
                      <p className="sticky top-0 z-10 border-b border-border bg-surface-muted/95 px-4 py-2 backdrop-blur">
                        <span className="bc-label bc-label--plain">{label}</span>
                      </p>
                      <div className="divide-y divide-border">
                        {groups[label].map((notif) => {
                          const { icon: NIcon, tone } = notifIcon(notif);
                          const unread = !notif.is_read;
                          return (
                            <div
                              key={notif.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleRead(notif.id, notif.link)}
                              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleRead(notif.id, notif.link); } }}
                              className={cn(
                                'relative flex cursor-pointer gap-3 px-4 py-3.5 transition-colors hover:bg-surface-elevated',
                                unread && 'bg-accent/[0.05] before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent',
                              )}
                            >
                              <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md border', tone)}>
                                <NIcon className="h-4 w-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <p className={cn('truncate text-sm', unread ? 'font-bold text-text' : 'font-medium text-text-muted')}>{notif.title}</p>
                                  {unread && <span className="sr-only">(ungelesen)</span>}
                                </div>
                                <div className="mt-0.5 line-clamp-2 text-sm leading-relaxed text-text-dim">{renderMessage(notif.message)}</div>
                                <p className="mt-1.5 text-xs tabular-nums text-text-dim">
                                  {formatDistanceToNow(parseISO(notif.created_at), { addSuffix: true, locale: de })}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ));
                })()
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface-elevated hover:text-text"
        aria-label={unreadCount > 0 ? `Benachrichtigungen (${unreadCount} ungelesen)` : 'Benachrichtigungen'}
        aria-expanded={isOpen}
      >
        {unreadCount > 0 ? <BellRing className="h-5 w-5 text-accent" aria-hidden="true" /> : <Bell className="h-5 w-5" aria-hidden="true" />}
        {unreadCount > 0 && <CountBadge value={unreadCount} className="absolute -right-0.5 -top-0.5" />}
      </button>
      {typeof document !== 'undefined' && createPortal(panel, document.body)}
    </>
  );
}
