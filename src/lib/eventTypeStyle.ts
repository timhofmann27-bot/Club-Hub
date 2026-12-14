import type { EventType } from '../types';
import type { StatusTone } from './rsvpStatus';

/**
 * Event-Typ-Farbcodierung — feste Tailwind-Klassen pro Typ
 * (keine dynamischen String-Interpolationen, damit der JIT die Klassen findet):
 *
 *   wanderung → grün (success) · sport → blau (--color-sport) · demo → rot (danger)
 *   spontan   → orange (warning) · event → accent (Default)
 */

const FALLBACK: EventType = 'event';

function normalize(type: string | null | undefined): EventType {
  if (type === 'event' || type === 'wanderung' || type === 'sport' || type === 'demo' || type === 'spontan') {
    return type;
  }
  return FALLBACK;
}

const DOT: Record<EventType, string> = {
  event: 'bg-accent',
  wanderung: 'bg-success',
  sport: 'bg-sport',
  demo: 'bg-danger',
  spontan: 'bg-warning',
};

const CHIP: Record<EventType, string> = {
  event: 'text-accent border-accent/25 bg-accent/10',
  wanderung: 'text-success border-success/25 bg-success/10',
  sport: 'text-sport border-sport/25 bg-sport/10',
  demo: 'text-danger border-danger/25 bg-danger/10',
  spontan: 'text-warning border-warning/25 bg-warning/10',
};

const STRIPE: Record<EventType, string> = {
  event: 'border-l-accent/70',
  wanderung: 'border-l-success/70',
  sport: 'border-l-sport/70',
  demo: 'border-l-danger/70',
  spontan: 'border-l-warning/70',
};

/** Kleiner farbiger Punkt (z. B. vor Datums-/Zeit-Spalten). */
export function eventTypeDot(type?: string | null): string {
  return DOT[normalize(type)];
}

/** Typ-Chip (Text + Border + bg) für kompakte Labels. */
export function eventTypeChip(type?: string | null): string {
  return CHIP[normalize(type)];
}

/** Linker Farb-Streifen für Zeilen-Karten. */
export function eventTypeStripe(type?: string | null): string {
  return STRIPE[normalize(type)];
}

/**
 * Konsolidiertes Event-Typ-Mapping — *einzige* Quelle für Anzeige-Label +
 * Farbcodierung. Ersetzt lokale `typeConfig` in CalendarPage, Pinnwand und
 * anderen Stellen, die nur das Label brauchen.
 */
export interface EventTypeMeta {
  label: string;
  dot: string;
  chip: string;
  stripe: string;
}

export const EVENT_TYPE_META: Record<EventType, EventTypeMeta> = {
  event:     { label: 'AKTION',     dot: DOT.event,     chip: CHIP.event,     stripe: STRIPE.event },
  wanderung: { label: 'WANDERUNG',  dot: DOT.wanderung, chip: CHIP.wanderung, stripe: STRIPE.wanderung },
  sport:     { label: 'SPORT',      dot: DOT.sport,     chip: CHIP.sport,     stripe: STRIPE.sport },
  demo:      { label: 'DEMO',       dot: DOT.demo,      chip: CHIP.demo,      stripe: STRIPE.demo },
  spontan:   { label: 'SPONTAN',    dot: DOT.spontan,   chip: CHIP.spontan,   stripe: STRIPE.spontan },
};

export function eventTypeMeta(type?: string | null): EventTypeMeta {
  return EVENT_TYPE_META[normalize(type)];
}

/** Nur das Label — bequem für Orte, die nur „AKTION"/„SPORT" etc. zeigen. */
export function eventTypeLabel(type?: string | null): string {
  return EVENT_TYPE_META[normalize(type)].label;
}

const TONE: Record<EventType, StatusTone> = {
  event: 'accent',
  wanderung: 'success',
  sport: 'sport',
  demo: 'danger',
  spontan: 'warning',
};

/** Ton für ui/Sticker & Co. — gleiche Farbzuordnung wie DOT/CHIP. */
export function eventTypeTone(type?: string | null): StatusTone {
  return TONE[normalize(type)];
}
