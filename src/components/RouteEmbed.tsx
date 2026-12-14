import { useEffect, useRef, useState } from "react";
import { Compass, ExternalLink, Route as RouteIcon, AlertTriangle } from "lucide-react";
import { buildKomootEmbedUrl, isSafeRouteLink, parseKomootTourId } from "../lib/routeLink";

interface RouteEmbedProps {
  url: string;
  height?: string;
}

type Provider = "komoot" | "outdooractive" | "alltrails" | "strava" | "wikiloc" | "unknown";

const PROVIDER_LABELS: Record<Provider, string> = {
  komoot: "Komoot",
  outdooractive: "Outdooractive",
  alltrails: "AllTrails",
  strava: "Strava",
  wikiloc: "Wikiloc",
  unknown: "externem Anbieter",
};

function detectProvider(url: string): Provider {
  const u = url.toLowerCase();
  if (u.includes("komoot.")) return "komoot";
  if (u.includes("outdooractive.")) return "outdooractive";
  if (u.includes("alltrails.")) return "alltrails";
  if (u.includes("strava.")) return "strava";
  if (u.includes("wikiloc.")) return "wikiloc";
  return "unknown";
}

/**
 * Stellt eine Routen-Karte eingebettet dar.
 *
 * Primär-Pfad: Komoot-Tour → iframe mit /embed (öffentlich, kein API-Key nötig).
 * Fallback-Pfade:
 *  - Komoot-Collection / nicht-embed-fähige Komoot-URL → Vorschau-Kachel mit Button
 *  - Andere Provider (Outdooractive, AllTrails, Strava, ...) → Vorschau-Kachel mit Button
 *  - Ungültige URL → Hinweis-Kachel
 *
 * Das iframe lädt asynchron. Wenn nach 8 Sekunden kein Load-Event gefeuert hat,
 * fällt die Komponente automatisch auf die Vorschau-Kachel zurück, damit nie ein
 * dauerhaft leerer iframe im UI steht.
 */
export default function RouteEmbed({ url, height = "h-[420px]" }: RouteEmbedProps) {
  const provider = detectProvider(url);
  const komootId = provider === "komoot" ? parseKomootTourId(url) : null;
  const [embedReady, setEmbedReady] = useState(false);
  const [embedFailed, setEmbedFailed] = useState(false);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    };
  }, []);

  // Fallback-Timer starten, sobald wir versuchen das iframe zu laden
  useEffect(() => {
    if (!(provider === "komoot" && komootId)) return;
    setEmbedReady(false);
    setEmbedFailed(false);
    fallbackTimer.current = setTimeout(() => {
      // Wenn nach 8s immer noch kein onLoad, zeigt Komoot vermutlich eine
      // Login/404-Seite → Vorschau-Kachel anzeigen
      setEmbedFailed(true);
    }, 8000);
    return () => {
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    };
  }, [provider, komootId]);

  // `new URL(...)` allein reicht nicht: `javascript:alert(1)` parst sauber und
  // landet sonst im href. Altbestand aus der Zeit vor der Server-Validierung
  // kann solche Werte enthalten, deshalb hier nochmal auf http/https pruefen.
  const isInvalidUrl = !isSafeRouteLink(url);

  if (isInvalidUrl) {
    return (
      <div className={`w-full ${height} rounded-lg overflow-hidden border border-warning/40 bg-surface-muted flex flex-col items-center justify-center text-center px-6`}>
        <AlertTriangle className="w-8 h-8 text-warning mb-3" />
        <p className="text-sm font-bold text-text">Ungültiger Routen-Link</p>
        <p className="text-xs text-text-dim mt-1 break-all">{url}</p>
      </div>
    );
  }

  // ── Komoot-Embed-Pfad ──────────────────────────────────────────────
  if (provider === "komoot" && komootId && !embedFailed) {
    const embedUrl = buildKomootEmbedUrl(komootId);
    return (
      <div className="space-y-3">
        <div className={`relative w-full ${height} rounded-lg overflow-hidden border border-border bg-surface-muted shadow-lg`}>
          {!embedReady && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-surface-muted">
              <Compass className="w-7 h-7 text-accent animate-pulse mb-2" />
              <span className="bc-label bc-label--plain">Route wird geladen …</span>
            </div>
          )}
          <iframe
            src={embedUrl}
            className="w-full h-full"
            style={{ border: 0 }}
            loading="lazy"
            title="Komoot-Route"
            allowFullScreen
            onLoad={() => {
              if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
              setEmbedReady(true);
            }}
            onError={() => setEmbedFailed(true)}
          />
        </div>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-border bg-surface-elevated py-2.5 text-xs font-bold text-text-dim transition-all hover:border-accent/40 hover:text-text active:scale-[0.98]"
        >
          <Compass className="w-4 h-4" /> Route auf Komoot öffnen
          <ExternalLink className="w-3 h-3 ml-1" />
        </a>
      </div>
    );
  }

  // ── Fallback: Vorschau-Kachel für alle anderen / fehlgeschlagenem Embed ──
  const label = PROVIDER_LABELS[provider];
  const hint = embedFailed
    ? "Die eingebettete Karte konnte nicht geladen werden. Öffne die Route direkt beim Anbieter."
    : "Tippen, um die komplette Karte mit Höhenprofil und Wegpunkten zu öffnen.";

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block w-full"
    >
      <div className={`relative flex w-full ${height} flex-col items-center justify-center overflow-hidden rounded-md border border-border bg-surface-muted px-6 text-center transition-all hover:border-accent/40`}>
        <div className="relative z-10 flex flex-col items-center gap-3">
          <div className="flex h-16 w-16 items-center justify-center rounded-md border border-accent/25 bg-accent/10">
            <RouteIcon className="w-8 h-8 text-accent" />
          </div>
          <div>
            <p className="text-sm font-bold text-text mb-1">Route auf {label} ansehen</p>
            <p className="text-xs text-text-dim leading-relaxed">{hint}</p>
          </div>
          <span className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-4 font-display text-xs font-bold uppercase tracking-[0.06em] text-accent-foreground">
            <ExternalLink className="w-3.5 h-3.5" /> Route öffnen
          </span>
        </div>
      </div>
    </a>
  );
}
