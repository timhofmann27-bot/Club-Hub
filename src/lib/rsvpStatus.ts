import { Check, Clock, HelpCircle, X, type LucideIcon } from 'lucide-react';

/**
 * Zentrale Darstellung des Rückmelde-Status (JT Broadcast 2.0).
 *
 * Vorher hatte jede Seite ihr eigenes Vokabular („Zusage / Dabei /
 * Zugesagt / Du bist dabei", „Absage / Abgesagt / Nein") und eigene
 * Farbklassen. Jetzt: ein Vokabular — Dabei · Vielleicht · Absage · Offen.
 */
export type RsvpStatus = 'yes' | 'maybe' | 'no' | 'pending';
export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'sport';

export interface RsvpMeta {
  status: RsvpStatus;
  /** Kurzlabel für Buttons und Sticker */
  label: string;
  /** Satz für Hero/Scoreboard („Du bist dabei") */
  sentence: string;
  tone: StatusTone;
  icon: LucideIcon;
}

export const RSVP_META: Record<RsvpStatus, RsvpMeta> = {
  yes: { status: 'yes', label: 'Dabei', sentence: 'Du bist dabei', tone: 'success', icon: Check },
  maybe: { status: 'maybe', label: 'Vielleicht', sentence: 'Du bist vielleicht dabei', tone: 'warning', icon: HelpCircle },
  no: { status: 'no', label: 'Absage', sentence: 'Du hast abgesagt', tone: 'danger', icon: X },
  pending: { status: 'pending', label: 'Offen', sentence: 'Noch offen', tone: 'neutral', icon: Clock },
};

export function normalizeRsvpStatus(status: string | null | undefined): RsvpStatus {
  return status === 'yes' || status === 'maybe' || status === 'no' ? status : 'pending';
}

export function rsvpMeta(status: string | null | undefined): RsvpMeta {
  return RSVP_META[normalizeRsvpStatus(status)];
}
