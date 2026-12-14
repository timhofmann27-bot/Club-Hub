import { useReducedMotion } from 'motion/react';

/**
 * Einheitliche Motion-Sprache (Mobile-Plan Phase 0.2).
 *
 * Alle Komponenten nutzen diese Tokens statt hartkodierter Werte, damit
 * Bewegungen überall gleich schnell und gleich „weich" sind. Wer
 * `prefers-reduced-motion` aktiviert hat, bekommt über `useSafeDuration`
 * Bewegungen auf 0s reduziert.
 */

/** Signature-Easing der App (cubic-bezier 0.16, 1, 0.3, 1). */
export const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/** Einheitliche Dauern in Sekunden. */
export const DURATION = {
  /** Mikro-Interaktionen: Reactions, Chips, Nachrichten. */
  fast: 0.25,
  /** Standard: Cards, Sections, Page-Transitions. */
  base: 0.5,
  /** Größere Entrances: Header, Hero, Stats. */
  slow: 0.8,
  /** Vollbild-Entrances: Register, Invite-Header. */
  enter: 1,
  /** Marken-Entrances: Login, Invite-Hero. */
  hero: 1.2,
} as const;

/** Schneller, federnder Spring für Icons/Badges. */
export const SPRING = { type: 'spring', stiffness: 400, damping: 30 } as const;

/** Weicher Spring für FAB & große Elemente. */
export const SPRING_SOFT = { type: 'spring', stiffness: 260, damping: 20 } as const;

/** Dauer, die `prefers-reduced-motion` respektiert (0s = ohne Bewegung). */
export function useSafeDuration(fallback: number = DURATION.base): number {
  const reduced = useReducedMotion();
  return reduced ? 0 : fallback;
}
