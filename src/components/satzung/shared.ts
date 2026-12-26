import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';

/** Kleine gemeinsame Helfer der Satzung (Regeln, Strafen, Beiträge). */

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || 'Fehler');
  return data as T;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** SQLite-Zeitstempel (UTC, ohne Zone) → „7. Dez. 2026“ */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  try {
    const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
    return format(parseISO(iso), 'd. MMM yyyy', { locale: de });
  } catch {
    return '';
  }
}

/** SQLite-Zeitstempel oder ISO → „26.12.2026, 14:30“ */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  try {
    const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
    return format(parseISO(iso), 'dd.MM.yyyy, HH:mm', { locale: de });
  } catch {
    return '';
  }
}

/** Reines Datum (YYYY-MM-DD) → „31. Dez. 2026“ */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '';
  try {
    return format(parseISO(value), 'd. MMM yyyy', { locale: de });
  } catch {
    return value;
  }
}
