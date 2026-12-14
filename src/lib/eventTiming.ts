import { isSameDay, parseISO } from 'date-fns';

/**
 * Zeitregeln für Aktionen — an einer Stelle statt in jeder Seite.
 */

/** Ohne Endzeit gilt eine Aktion nach Beginn so lange als „läuft". */
const LIVE_WINDOW_MS = 4 * 60 * 60 * 1000;

export function toDate(value: string | Date): Date {
  return typeof value === 'string' ? parseISO(value) : value;
}

/** Läuft gerade (Beginn erreicht, höchstens 4 h her). */
export function isEventLive(date: string | Date, now: Date = new Date()): boolean {
  const start = toDate(date).getTime();
  const t = now.getTime();
  return start <= t && t - start < LIVE_WINDOW_MS;
}

export function isEventToday(date: string | Date, now: Date = new Date()): boolean {
  return isSameDay(toDate(date), now);
}

/** „Vielleicht" ist nur bei Aktionen erlaubt, die ≥ 30 Tage entfernt sind. */
export const MAYBE_MIN_DAYS = 30;

/** Ganze Tage bis zum Beginn, aufgerundet (wie bisher in Dashboard und Aktion-Seite). */
export function daysUntil(date: string | Date, now: Date = new Date()): number {
  return Math.ceil((toDate(date).getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function isMaybeAllowed(date: string | Date, now: Date = new Date()): boolean {
  return daysUntil(date, now) >= MAYBE_MIN_DAYS;
}
