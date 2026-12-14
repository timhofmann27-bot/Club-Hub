/**
 * Routen-Links (Komoot, Outdooractive, AllTrails, ...) an Events.
 *
 * Bewusst frei von DB- und zod-Abhaengigkeiten: Der Wert wird sowohl im
 * Backend validiert (helpers.ts / schemas.ts) als auch im Frontend gerendert
 * (RouteEmbed.tsx). Eine geteilte Quelle verhindert, dass beide Seiten
 * auseinanderlaufen.
 */

/** Erlaubte Schemata. Alles andere ist im href/iframe-src ein XSS-Vektor. */
const SAFE_PROTOCOLS = ['http:', 'https:'];

/**
 * Prueft, ob ein Routen-Link gefahrlos als href oder iframe-src verwendbar ist.
 *
 * `new URL('javascript:alert(1)')` parst erfolgreich — eine reine
 * "ist das eine URL"-Pruefung reicht deshalb nicht aus.
 */
export function isSafeRouteLink(value: string): boolean {
  try {
    return SAFE_PROTOCOLS.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/**
 * Vereinheitlicht Formular-Eingaben: Leerstring, Whitespace und undefined
 * werden zu `null`, damit "kein Link gesetzt" in DB und UI genau einen Wert
 * hat. Der Route-Tab haengt an genau dieser Unterscheidung.
 */
export function normalizeRouteLink(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export const ROUTE_LINK_MAX_LENGTH = 500;
export const ROUTE_LINK_ERROR = 'Routen-Link muss mit http:// oder https:// beginnen';

/**
 * Zieht die Tour-ID aus einer Komoot-URL — oder null, wenn die URL keine
 * einbettbare Tour bezeichnet.
 *
 * Die frühere Regex-Variante verlangte, dass `tour/<id>` unmittelbar auf die
 * Domain folgt (optional nach `user/<id>/`). Komoot leitet inzwischen aber auf
 * Sprachpfade um — `komoot.de/tour/123` antwortet mit 301 auf
 * `komoot.com/de-de/tour/123`. Genau diese Adresse kopieren Nutzer aus der
 * Adresszeile, und daran scheiterte der Abgleich: Es wurde nie ein iframe
 * aufgebaut, die Ansicht zeigte sofort die Ersatzkachel mit Link.
 *
 * Statt den Regex um weitere Sonderfälle zu ergänzen, werden hier die
 * Pfadsegmente durchsucht. Das ist unempfindlich gegen Sprachpräfixe,
 * Query-Parameter und angehängte Schrägstriche.
 *
 * Sammlungen (`/collection/<id>`) liefern bewusst weiterhin null — sie haben
 * keine Embed-Ansicht.
 */
export function parseKomootTourId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!SAFE_PROTOCOLS.includes(parsed.protocol)) return null;
    if (!/(^|\.)komoot\.[a-z.]+$/i.test(parsed.hostname)) return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    const tourIndex = segments.findIndex(
      (segment) => segment.toLowerCase() === 'tour' || segment.toLowerCase() === 'smarttour'
    );
    if (tourIndex === -1) return null;

    const candidate = segments[tourIndex + 1];
    return candidate && /^\d+$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Baut die einbettbare Adresse zu einer Tour-ID.
 *
 * Bewusst komoot.com ohne Sprachpräfix: komoot.de beantwortet den Embed-Pfad
 * mit einer 301-Weiterleitung auf komoot.com, und ein Redirect im iframe muss
 * zusätzlich von der Content-Security-Policy erlaubt sein.
 */
export function buildKomootEmbedUrl(tourId: string): string {
  return `https://www.komoot.com/tour/${tourId}/embed`;
}
