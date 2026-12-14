import { Link } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, QrCode, TrainFront } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import Panel from '../ui/Panel';
import DateBadge from '../ui/DateBadge';
import Sticker from '../ui/Sticker';
import Countdown from '../ui/Countdown';
import RsvpControl from '../ui/RsvpControl';
import LiveDot from '../ui/LiveDot';
import { ButtonLink } from '../ui/Button';
import IconButton from '../ui/IconButton';
import { HeatWarning } from '../event-details/HeatWarning';
import { rsvpMeta } from '../../lib/rsvpStatus';
import { eventTypeLabel, eventTypeTone } from '../../lib/eventTypeStyle';
import { isEventLive, isEventToday, isMaybeAllowed } from '../../lib/eventTiming';
import type { WeatherData } from '../../lib/weather';
import type { InvitationWithEvent } from '../../types';
import { eventHref } from './RsvpRow';
import { typesetTitle } from '../../lib/utils';

/**
 * „Nächster Termin" als Scoreboard: Datumsblock, Titel, Zeit/Ort,
 * Countdown, darunter die Rückmeldung (falls offen), Check-in am
 * Aktionstag und die Hitzewarnung. Ersetzt die alte NextEventHero-
 * Variante, deren große Tagesziffer rechts aus der Karte lief.
 */
interface NextActionCardProps {
  inv: InvitationWithEvent;
  weather: WeatherData | null;
  onRespond: (token: string, status: 'yes' | 'maybe' | 'no') => void;
  onRoute: (inv: InvitationWithEvent) => void;
}

export default function NextActionCard({ inv, weather, onRespond, onRoute }: NextActionCardProps) {
  const date = parseISO(inv.date);
  const status = rsvpMeta(inv.status);
  const pending = status.status === 'pending';
  const live = isEventLive(date);
  const today = isEventToday(date);

  return (
    <Panel as="section" padding="none" aria-labelledby="next-action-title">
      <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="bc-label">Nächster Termin</span>
          {live ? (
            <Sticker tone="danger" solid>
              <LiveDot className="text-on-danger" />
              Läuft
            </Sticker>
          ) : (
            <Sticker tone={status.tone} icon={status.icon}>
              {pending ? 'Antwort offen' : status.label}
            </Sticker>
          )}
        </div>

        <div className="mt-3 flex items-start gap-3">
          <DateBadge date={date} size="lg" highlight />
          <div className="min-w-0 flex-1">
            <h2 id="next-action-title" className="font-display text-xl font-bold leading-tight text-text">
              <Link to={eventHref(inv)} className="-my-2.5 block py-2.5 transition-colors hover:text-accent">
                {typesetTitle(inv.title)}
              </Link>
            </h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-muted">
              <span className="flex items-center gap-1 tabular-nums">
                <Clock className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                {format(date, 'EEE', { locale: de })} · {format(date, 'HH:mm')} Uhr
              </span>
              {inv.location && (
                <span className="flex min-w-0 max-w-full items-center gap-1">
                  <MapPin className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                  <span className="truncate">{inv.location}</span>
                </span>
              )}
            </p>
            <div className="mt-2">
              <Sticker tone={eventTypeTone(inv.type)}>{eventTypeLabel(inv.type)}</Sticker>
            </div>
          </div>
        </div>

        {!live && <Countdown target={inv.date} className="mt-4" />}
      </div>

      {pending && (
        <div className="border-t border-border p-4">
          <p className="bc-label bc-label--plain mb-2">Bist du dabei?</p>
          <RsvpControl
            current={inv.status}
            maybeDisabled={!isMaybeAllowed(date)}
            onRespond={(s) => onRespond(inv.token, s)}
          />
        </div>
      )}

      {today && inv.event_id && (
        <div className="border-t border-border p-4">
          <ButtonLink to="/checkin" variant="outline" icon={QrCode} block>
            Vor Ort einchecken
          </ButtonLink>
        </div>
      )}

      {weather?.day2 && (
        <div className="border-t border-border p-4 empty:hidden">
          <HeatWarning
            tempMax={weather.day2.temp}
            tempMin={weather.day2.tempMin}
            rainProb={weather.day2.rainProb}
            location={inv.location}
            variant="banner"
          />
        </div>
      )}

      <div className="flex items-center gap-2 border-t border-border p-2">
        <ButtonLink to={eventHref(inv)} variant="ghost" size="sm" iconRight={ArrowRight} className="flex-1 justify-between">
          Details & Planung
        </ButtonLink>
        {inv.location && (
          <IconButton icon={TrainFront} label="Anreise planen" onClick={() => onRoute(inv)} />
        )}
      </div>
    </Panel>
  );
}
