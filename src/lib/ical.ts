/**
 * Reiner iCal-Builder für den Kalender-Sync-Feed (C2).
 *
 * Aus der Calendar-Sync-Route extrahiert, damit die VALARM-Erinnerungen
 * deterministisch testbar sind (tests/calendar.test.ts) und die Route nur
 * noch Daten liefert.
 */

export interface ICalEvent {
  id: number;
  title: string;
  description?: string | null;
  date: string;
  location?: string | null;
  meeting_point?: string | null;
  status?: string;
  /** Pro-Event-Erinnerungen (RFC-5545-TRIGGER). Überschreibt die globalen Alarme. */
  alarms?: string[] | null;
  /** Optionale individuelle UID (z. B. für Serien-Instanzen). */
  uid?: string;
}

export interface CalendarBuildOptions {
  /** Name des Kalenders (X-WR-CALNAME), z. B. "Vereinsrunde - Max" */
  calendarName: string;
  events: ICalEvent[];
  /** VALARM-Erinnerungen pro Event (RFC-5545 TRIGGER-Wert, z. B. "-PT24H"). */
  alarms?: string[];
  /** Dauer pro Event in Millisekunden (Standard: 3 Stunden). */
  durationMs?: number;
}

/** RFC-5545 UTC-Format: YYYYMMDDTHHMMSSZ */
export function formatICalDate(dateStr: string): string {
  const d = new Date(dateStr);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const date = String(d.getUTCDate()).padStart(2, '0');
  const hours = String(d.getUTCHours()).padStart(2, '0');
  const minutes = String(d.getUTCMinutes()).padStart(2, '0');
  const seconds = String(d.getUTCSeconds()).padStart(2, '0');
  return `${year}${month}${date}T${hours}${minutes}${seconds}Z`;
}

/** Komma, Semikolon und Backslash müssen im iCal-Text escaped werden. */
function escapeIcs(value: string): string {
  return value.replace(/[,;\\]/g, '\\$&').replace(/\r?\n/g, '\\n');
}

export function buildCalendarIcs({
  calendarName,
  events,
  alarms = ['-PT24H', '-PT2H'],
  durationMs = 3 * 60 * 60 * 1000,
}: CalendarBuildOptions): string {
  let ical = '';
  ical += 'BEGIN:VCALENDAR\r\n';
  ical += 'VERSION:2.0\r\n';
  ical += 'PRODID:-//Vereinsrunde//NONSGML Calendar Sync//DE\r\n';
  ical += 'CALSCALE:GREGORIAN\r\n';
  ical += 'METHOD:PUBLISH\r\n';
  ical += `X-WR-CALNAME:${escapeIcs(calendarName)}\r\n`;
  ical += 'X-WR-TIMEZONE:UTC\r\n';
  ical += 'REFRESH-INTERVAL;VALUE=DURATION:PT2H\r\n';
  ical += 'X-PUBLISHED-TTL:PT2H\r\n';

  const nowStr = formatICalDate(new Date().toISOString());

  for (const ev of events) {
    const start = formatICalDate(ev.date);
    const end = formatICalDate(new Date(new Date(ev.date).getTime() + durationMs).toISOString());

    let desc = ev.description || '';
    if (ev.meeting_point) {
      desc += `\nTreffpunkt: ${ev.meeting_point}`;
    }
    if (ev.status) {
      desc += `\nStatus: ${ev.status === 'yes' ? 'Dabei' : 'Vielleicht'}`;
    }

    const summary = escapeIcs(ev.title || 'Aktion');
    const uid = ev.uid || `event-${ev.id}@jt-orga.de`;

    ical += 'BEGIN:VEVENT\r\n';
    ical += `UID:${uid}\r\n`;
    ical += `DTSTAMP:${nowStr}\r\n`;
    ical += `DTSTART:${start}\r\n`;
    ical += `DTEND:${end}\r\n`;
    ical += `SUMMARY:${summary}\r\n`;
    ical += `DESCRIPTION:${escapeIcs(desc)}\r\n`;
    if (ev.location) {
      ical += `LOCATION:${escapeIcs(ev.location)}\r\n`;
    }
    // C2: Erinnerungen pro Event. Per-Event-Werte (calendar_alarms) gewinnen
    // vor dem globalen Standard (1 Tag + 2 Stunden vorher).
    // explizit gesetzt (auch leer = keine Erinnerungen) gewinnt vor dem Standard
    const eventAlarms = ev.alarms !== undefined && ev.alarms !== null ? ev.alarms : alarms;
    for (const trigger of eventAlarms) {
      ical += 'BEGIN:VALARM\r\n';
      ical += 'ACTION:DISPLAY\r\n';
      ical += `DESCRIPTION:Erinnerung: ${summary}\r\n`;
      ical += `TRIGGER:${trigger}\r\n`;
      ical += 'END:VALARM\r\n';
    }
    ical += 'END:VEVENT\r\n';
  }

  ical += 'END:VCALENDAR\r\n';
  return ical;
}
