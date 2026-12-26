/**
 * Liest einen Farb-Token des aktiven Themes zur Laufzeit.
 *
 * Für Stellen, die keine CSS-Klassen nutzen können (Canvas-Konfetti,
 * Leaflet-Marker, Meta-Theme-Color): so folgen auch sie dem Shop-Theme,
 * statt fest auf Ember-Orange zu stehen.
 */
export function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export const accentColor = () => cssVar('--color-accent', '#3b2fb5');
export const textColor = () => cssVar('--color-text', '#17163a');
export const surfaceColor = () => cssVar('--color-surface', '#f4f5fb');
