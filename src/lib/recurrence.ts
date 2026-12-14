import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  endOfDay,
  parseISO,
  startOfDay,
} from 'date-fns';

/**
 * Wiederkehrende Events (Perfektions-Plan C4).
 *
 * Events können als täglich/wöchentlich/monatlich/jährlich markiert werden
 * (Spalte `events.recurrence_pattern`). Diese reinen Funktionen erzeugen die
 * konkreten Instanzen eines Termins innerhalb eines Zeitraums — geteilt
 * zwischen Frontend (Kalender) und Tests. Keine DB-, keine Netz-Zugriffe.
 */

export const RECURRENCE_PATTERNS = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type RecurrencePattern = (typeof RECURRENCE_PATTERNS)[number];

export const RECURRENCE_LABELS: Record<RecurrencePattern, string> = {
  daily: 'Täglich',
  weekly: 'Wöchentlich',
  monthly: 'Monatlich',
  yearly: 'Jährlich',
};

export function isRecurrencePattern(value: unknown): value is RecurrencePattern {
  return typeof value === 'string' && (RECURRENCE_PATTERNS as readonly string[]).includes(value);
}

// Instanz beim n-ten Wiederholungsschritt — IMMER von der Basis aus gerechnet.
// Verkettetes addMonths würde nach dem ersten Clamp dauerhaft auf dem
// geklemmten Tag bleiben (Jan 31 → Feb 28 → Mrz 28), während addMonths(base, n)
// den ursprünglichen Tag erhält und pro Zielmonat korrekt klemmt
// (Jan 31 → Feb 28 → Mrz 31 → Apr 30).
const instanceAt = (base: Date, step: number, pattern: RecurrencePattern): Date => {
  switch (pattern) {
    case 'daily': return addDays(base, step);
    case 'weekly': return addWeeks(base, step);
    case 'monthly': return addMonths(base, step); // 31. → 28./29. Feb, dann wieder 31.
    case 'yearly': return addYears(base, step);   // 29. Feb → 28. Feb in Normaljahren
  }
};

export interface ExpandRecurringOptions {
  /** ISO-Datumsstring des Basis-Termins (events.date), inkl. Uhrzeit. */
  baseDate: string;
  /** null/undefined = einmaliges Event (liefert höchstens den Basistermin). */
  pattern: RecurrencePattern | null | undefined;
  /** Optionales Ende der Serie (ISO). Instanzen an/ab diesem Tag entfallen. */
  until?: string | null;
  /** Zeitraum-Fenster; Instanzen außerhalb werden nicht geliefert. */
  rangeStart?: Date;
  rangeEnd?: Date;
  /**
   * Optionale Liste von ISO-Datums-Strings ('yyyy-MM-dd'), die aus der
   * Expansion ausgenommen werden — typischerweise aus `recurrence_exceptions`
   * mit `kind='cancelled'`. `rangeStart`/`rangeEnd` werden weiterhin oben
   * zugeschnitten; hier geht es nur um die Tag-genauen Ausnahmen.
   */
  exceptions?: readonly string[] | null;
}

/**
 * Liefert die Instanz-Zeitpunkte eines Events innerhalb [rangeStart, rangeEnd].
 * Die Uhrzeit des Basis-Termins bleibt bei jeder Instanz erhalten.
 * Für einmalige Events: [Basis] falls im Zeitraum, sonst [].
 */
export function expandRecurringDates(options: ExpandRecurringOptions): Date[] {
  const { pattern, until, exceptions } = options;
  const rangeStart = options.rangeStart ?? startOfDay(addDays(new Date(), -30));
  const rangeEnd = options.rangeEnd ?? endOfDay(addYears(new Date(), 2));

  const base = parseISO(options.baseDate);
  if (Number.isNaN(base.getTime())) return [];

  // Exception-Tage als Set (yyyy-MM-dd) vorbereiten — Lookup in O(1).
  const exceptionDates = exceptions && exceptions.length > 0 ? new Set(exceptions) : null;
  const matchesException = (instance: Date) => {
    if (!exceptionDates) return false;
    const key = `${instance.getFullYear()}-${String(instance.getMonth() + 1).padStart(2, '0')}-${String(instance.getDate()).padStart(2, '0')}`;
    return exceptionDates.has(key);
  };

  if (!pattern) {
    return base >= rangeStart && base <= rangeEnd && !matchesException(base) ? [base] : [];
  }

  // Das Serien-Ende ist tagesgenau (Date-Picker liefert 'yyyy-MM-dd'): die
  // Instanz AM Enddatum gehört noch zur Serie, also bis Tagesende rechnen.
  const untilDate = until ? endOfDay(parseISO(until)) : null;
  if (untilDate && Number.isNaN(untilDate.getTime())) {
    // Ungültiges Enddatum: Serie gilt als unbegrenzt statt die Anfrage zu brechen.
    return expandRecurringDates({ ...options, until: null });
  }

  const instances: Date[] = [];
  // Sicherheitsgrenze: rangeEnd begrenzt die Schleife, aber schützt zusätzlich
  // vor einem Endloslauf bei kaputten Daten.
  const maxIterations = 2000;
  for (let i = 0; i < maxIterations; i++) {
    const current = instanceAt(base, i, pattern);
    if (current > rangeEnd) break;
    if (untilDate && current > untilDate) break;
    if (current >= rangeStart && !matchesException(current)) instances.push(current);
  }
  return instances;
}
