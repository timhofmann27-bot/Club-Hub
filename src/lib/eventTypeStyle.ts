import type { StatusTone } from './rsvpStatus';
import { resolveEventType } from './eventTypes.ts';
import { getEventTypeConfig } from './eventTypeStore.ts';

/** Name und Farbton einer Terminart – einzige Quelle für die Anzeige. */
const lookup = (type?: string | null) => resolveEventType(getEventTypeConfig().types, type);

export function eventTypeLabel(type?: string | null): string {
  return lookup(type).label;
}

/** Ton für ui/Sticker & Co. */
export function eventTypeTone(type?: string | null): StatusTone {
  return lookup(type).tone;
}
