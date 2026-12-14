import { MapPin, Users, Clock } from "lucide-react";
import { format, parseISO } from "date-fns";
import { de } from "date-fns/locale";
import DateBadge from "../ui/DateBadge";
import Sticker from "../ui/Sticker";
import Countdown from "../ui/Countdown";
import LiveDot from "../ui/LiveDot";
import { rsvpMeta } from "../../lib/rsvpStatus";
import { eventTypeLabel, eventTypeTone } from "../../lib/eventTypeStyle";
import { isEventLive } from "../../lib/eventTiming";
import { typesetTitle } from "../../lib/utils";
import { useEffect, useState } from "react";
import { differenceInSeconds } from "date-fns";

/**
 * Kopf der Terminseite mit
 * Scoreboard mit Datumsblock, Titel (h1), Zeit/Ort, Countdown und
 * Status-Stickern. Danach die Rückmeldefrist als eskalierender Hinweis.
 */
interface MemberEventHeroProps {
  title: string;
  date: string;
  location?: string | null;
  type?: string | null;
  status: string | null | undefined;
  attendingCount: number;
  deadline?: string | null;
  isPast: boolean;
  /** Verwaltungs-Ansicht: kein eigener Rückmeldestatus */
  hideStatus?: boolean;
}

export default function MemberEventHero({ title, date, location, type, status, attendingCount, deadline, isPast, hideStatus = false }: MemberEventHeroProps) {
  const parsed = parseISO(date);
  const st = rsvpMeta(status);
  const live = isEventLive(parsed);
  const time = format(parsed, "HH:mm");

  return (
    <header className="mt-3">

      <div className="bc-panel mt-4 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <DateBadge date={parsed} size="lg" highlight={!isPast} />
          <div className="min-w-0 flex-1">
            <p className="bc-label bc-label--plain text-accent">{format(parsed, "EEEE", { locale: de })}</p>
            <h1 className="mt-1 font-display text-2xl font-bold leading-tight text-text sm:text-[1.75rem]">{typesetTitle(title)}</h1>
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-text-muted">
              <span className="flex items-center gap-1 tabular-nums">
                <Clock className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" /> {time} Uhr
              </span>
              {location && (
                <span className="flex min-w-0 max-w-full items-center gap-1">
                  <MapPin className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                  <span className="truncate">{location}</span>
                </span>
              )}
            </p>
          </div>
        </div>

        {live ? (
          <div className="mt-4">
            <Sticker tone="danger" solid>
              <LiveDot className="text-on-danger" /> Läuft gerade
            </Sticker>
          </div>
        ) : (
          <Countdown target={date} isPast={isPast} className="mt-4" />
        )}

        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
          {!hideStatus && <Sticker tone={st.tone} icon={st.icon}>{st.status === "pending" ? "Noch keine Rückmeldung" : st.sentence}</Sticker>}
          <Sticker tone="neutral" icon={Users}>{attendingCount} dabei</Sticker>
          {type && <Sticker tone={eventTypeTone(type)}>{eventTypeLabel(type)}</Sticker>}
        </div>
      </div>

      {deadline && !isPast && <DeadlineNotice deadline={deadline} />}
    </header>
  );
}

/** Rückmeldefrist: eskaliert erst, wenn es knapp wird. */
function DeadlineNotice({ deadline }: { deadline: string }) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() => Math.max(0, differenceInSeconds(parseISO(deadline), new Date())));

  useEffect(() => {
    const target = parseISO(deadline);
    const tick = () => setSecondsLeft(Math.max(0, differenceInSeconds(target, new Date())));
    tick();
    const isFinalHour = differenceInSeconds(target, new Date()) < 3600;
    const timer = setInterval(tick, isFinalHour ? 1000 : 60_000);
    return () => clearInterval(timer);
  }, [deadline]);

  if (secondsLeft === 0) return null;

  const days = Math.floor(secondsLeft / 86400);
  const hours = Math.floor((secondsLeft % 86400) / 3600);
  const minutes = Math.floor((secondsLeft % 3600) / 60);
  const seconds = secondsLeft % 60;
  const isCritical = secondsLeft < 3 * 3600;
  const isSoon = secondsLeft < 24 * 3600;
  const tone = isCritical ? "border-danger/50 bg-danger/10 text-danger" : isSoon ? "border-warning/50 bg-warning/10 text-warning" : "border-border bg-surface-muted text-text-muted";
  const remaining =
    days > 0 ? `noch ${days} ${days === 1 ? "Tag" : "Tage"}` : hours > 0 ? `noch ${hours} Std. ${minutes} Min.` : `noch ${minutes}:${String(seconds).padStart(2, "0")} Min.`;

  return (
    <div className={`mt-3 flex min-h-11 items-center gap-2 rounded-md border px-3 py-2 ${tone}`} role={isCritical ? "alert" : undefined}>
      <Clock className={`h-4 w-4 shrink-0 ${isCritical ? "motion-safe:animate-pulse" : ""}`} aria-hidden="true" />
      <span className="text-sm font-semibold">
        Rückmeldung {remaining}
        {isCritical && <span className="ml-1 font-bold uppercase">· läuft ab</span>}
      </span>
    </div>
  );
}
