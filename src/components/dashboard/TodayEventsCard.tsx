import { Link } from 'react-router-dom';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { format, parseISO, isSameDay } from 'date-fns';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import LiveDot from '../ui/LiveDot';
import { rsvpMeta } from '../../lib/rsvpStatus';
import { isEventLive } from '../../lib/eventTiming';
import type { InvitationWithEvent } from '../../types';
import { eventHref } from './RsvpRow';

interface TodayEventsCardProps {
  events: InvitationWithEvent[];
}

/** Heute auf dem Programm — Zeitspalte, Titel, Status als Sticker. */
export default function TodayEventsCard({ events }: TodayEventsCardProps) {
  if (events.length === 0) return null;

  return (
    <Panel label="Heute" padding="sm" className="px-4">
      <ul className="divide-y divide-border">
        {events.map((inv) => {
          const deadline = inv.response_deadline ? parseISO(inv.response_deadline) : null;
          const deadlineToday = !!deadline && isSameDay(deadline, new Date());
          const status = rsvpMeta(inv.status);
          const live = isEventLive(inv.date);
          return (
            <li key={inv.id}>
              <Link to={eventHref(inv)} className="group flex min-h-12 items-center gap-3 py-2">
                <span className="w-12 shrink-0 font-display text-sm font-bold tabular-nums text-accent">
                  {format(parseISO(inv.date), 'HH:mm')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.9375rem] font-semibold text-text group-hover:text-accent">{inv.title}</span>
                  {status.status === 'pending' && deadlineToday && deadline && (
                    <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-danger">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Antwortfrist heute {format(deadline, 'HH:mm')} Uhr
                    </span>
                  )}
                </span>
                {live ? (
                  <Sticker tone="danger" solid>
                    <LiveDot className="text-on-danger" />
                    Läuft
                  </Sticker>
                ) : (
                  <Sticker tone={status.tone}>{status.label}</Sticker>
                )}
                <ChevronRight className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
