import { Link } from 'react-router-dom';
import { Clock, MapPin, TrainFront } from 'lucide-react';
import { differenceInHours, format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import DateBadge from '../ui/DateBadge';
import Sticker from '../ui/Sticker';
import IconButton from '../ui/IconButton';
import RsvpControl from '../ui/RsvpControl';
import { rsvpMeta } from '../../lib/rsvpStatus';
import { eventTypeLabel, eventTypeTone } from '../../lib/eventTypeStyle';
import { isMaybeAllowed } from '../../lib/eventTiming';
import { typesetTitle } from '../../lib/utils';
import type { InvitationWithEvent } from '../../types';

/**
 * Eine Einladung als Listenzeile (Broadcast 2.0): Datumsblock, Titel,
 * Zeit/Ort, Typ- und Frist-Sticker. Offene Einladungen bekommen die
 * Dabei/Vielleicht/Absage-Buttons direkt darunter — ersetzt die
 * Swipe-Karten (dort löste schon senkrechtes Scrollen eine Absage aus).
 *
 * Gedacht für Listen in einem Panel mit `divide-y` (keine Box in der Box).
 */
export interface RsvpRowProps {
  inv: InvitationWithEvent;
  onRespond?: (token: string, status: 'yes' | 'maybe' | 'no') => void;
  onRoute?: (inv: InvitationWithEvent) => void;
  /** Rückmelde-Buttons zeigen (Standard: nur wenn noch offen) */
  showControl?: boolean;
}

export function eventHref(inv: InvitationWithEvent): string {
  return `/events/${inv.event_id}`;
}

function DeadlineSticker({ deadline }: { deadline: string }) {
  const d = parseISO(deadline);
  const hours = differenceInHours(d, new Date());
  if (Number.isNaN(d.getTime()) || hours < 0) return null;
  const tone = hours < 24 ? 'danger' : hours < 72 ? 'warning' : 'neutral';
  return (
    <Sticker tone={tone} icon={Clock}>
      Frist {format(d, hours < 24 ? "HH:mm 'Uhr'" : 'EEE dd.MM.', { locale: de })}
    </Sticker>
  );
}

export default function RsvpRow({ inv, onRespond, onRoute, showControl }: RsvpRowProps) {
  const date = parseISO(inv.date);
  const status = rsvpMeta(inv.status);
  const pending = status.status === 'pending';
  const withControl = (showControl ?? pending) && !!onRespond;

  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <DateBadge date={date} size="md" />
        <div className="min-w-0 flex-1">
          <Link
            to={eventHref(inv)}
            className="-my-2.5 block min-h-11 py-2.5 font-display text-[1.0625rem] font-bold leading-snug text-text transition-colors hover:text-accent"
          >
            <span className="line-clamp-2">{typesetTitle(inv.title)}</span>
          </Link>
          <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-text-dim">
            <span className="flex items-center gap-1 tabular-nums">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {format(date, 'HH:mm')} Uhr
            </span>
            {inv.location && (
              <span className="flex min-w-0 max-w-full items-center gap-1">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{inv.location}</span>
              </span>
            )}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Sticker tone={eventTypeTone(inv.type)}>{eventTypeLabel(inv.type)}</Sticker>
            {pending && inv.response_deadline ? (
              <DeadlineSticker deadline={inv.response_deadline} />
            ) : (
              !pending && (
                <Sticker tone={status.tone} icon={status.icon}>
                  {status.label}
                </Sticker>
              )
            )}
          </div>
        </div>
        {onRoute && inv.location && (
          <IconButton icon={TrainFront} label="Anreise planen" variant="secondary" onClick={() => onRoute(inv)} />
        )}
      </div>
      {withControl && (
        <RsvpControl
          compact
          className="mt-3"
          current={inv.status}
          maybeDisabled={!isMaybeAllowed(inv.date)}
          onRespond={(s) => onRespond!(inv.token, s)}
        />
      )}
    </div>
  );
}
