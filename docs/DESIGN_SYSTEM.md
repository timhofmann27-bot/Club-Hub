# Club-Hub – Designsystem

Ein Designsystem für die ganze App: Mitglieder, Login/Registrierung und
Verwaltung. Bildsprache „Sendung“: Laufband, Anzeigetafeln, Farbblöcke,
Sticker und Versalien-Labels mit Akzentquadrat. Standard hell (Indigo), dazu fünf dunkle Shop-Themes.

Tokens leben in `src/index.css` (`@theme`), die Bausteine in
`src/components/ui/` (API: [`COMPONENTS.md`](COMPONENTS.md)).

## Grundregeln

| Regel | Umsetzung |
|---|---|
| Keine Hex-Werte in Komponenten | nur Tokens (`text-text`, `bg-surface-muted`, `border-border` …). Ausnahme: Artwork der Shop-Banner in `src/lib/shopCatalog.ts` |
| Text ≥ 11 px | kleinste Stufe `text-micro` (11 px); `text-[7–10px]` gibt es nicht |
| Touch-Ziele ≥ 44 px | `min-h-11` bzw. `h-11 w-11`; `Button`/`IconButton`/`Tabs` erfüllen das von Haus aus |
| Eingaben `text-base` | 16 px gegen den iOS-Zoom – auch ab `sm` |
| Radius 4–12 px | `rounded-xs` 4 · `sm` 6 · `md` 8 · `lg` 10 · `xl` 12; `rounded-full` nur für Avatare/Punkte |
| Status nie nur über Farbe | Sticker mit Text + Symbol, Legenden in Diagrammen |
| Nur Lucide-Icons | keine Emojis in UI und Toasts |
| Keine Boxen in Boxen | Listen in Panels mit `divide-y`, nicht mit eigenen umrandeten Kästen |
| Genau ein `h1` pro Seite | `PageHeader`, `MemberEventHero`, `AuthShell` bzw. `StatusCard` |

## Farben (Indigo, Standard)

| Token | Wert | Einsatz |
|---|---|---|
| `surface` / `surface-muted` / `surface-elevated` | `#f4f5fb` / `#ffffff` / `#e9ebf7` | Seite / Panels / Eingaben, Menüs |
| `border` / `border-strong` | `#dadef0` / `#abb2d3` | Linien / betonte Ränder |
| `text` / `text-muted` / `text-dim` | `#17163a` / `#42446a` / `#585b7d` | Haupt- / Fließ- / Nebentext |
| `accent` / `accent-hover` / `accent-foreground` | `#3b2fb5` / `#2d2391` / `#ffffff` | Aktion; Schrift auf Indigo |
| `success` · `warning` · `danger` · `info` | `#13693a` · `#805009` · `#a8343a` · `#1f6072` | Dabei · Vielleicht · Absage/Fehler · Hinweis/Bahn |
| `on-success` · `on-warning` · `on-danger` · `on-info` | `#ffffff` | Text auf gefüllten Statusflächen |
| `sport` | `#8a2f80` | Terminart-Ton (Pflaume), klar vom Akzent getrennt |
| `rarity-common/rare/epic/legendary` | Spielfarben | nur Shop-Seltenheit, themenunabhängig |

**Akzent-Regel:** Indigo ist die Aktionsfarbe (primärer Button, aktiver Reiter,
Akzentbalken, Label-Quadrat). Grün heißt immer „dabei“ oder „geschafft“ und ist
nie Aktionsfarbe; Fehler/Absage sind `danger`.

**Icon:** Quelle ist `docs/brand/icon.svg` (randlos). Daraus entstehen alle PNGs:
abgerundet mit transparenten Ecken (`icon-*`, `jt-logo*`, `favicon-64`), randlos
ohne eigene Ecken (`icon-maskable-*`, `apple-touch-icon` – das Handy rundet selbst).

**Schatten** (`shadow-glow`, `shadow-panel`, `shadow-overlay`) entstehen per
`color-mix` aus dem aktiven Akzent und folgen damit dem Theme. `shadow-glow` nur
am primären Button.

### Shop-Themes

`stealth-dark`, `patriot-red`, `forest-green`, `alpine-frost`, `obsidian-night`
definieren jeweils den **vollständigen** Satz aller Farb-Tokens. Akzent ≠
Status-/Typfarben. `tests/themeContrast.test.ts` prüft Vollständigkeit und WCAG AA
(Text auf allen drei Flächen, `accent-foreground` auf `accent`, `on-*` auf
Statusfarben). `ThemeProvider` setzt `meta theme-color` aus `--color-surface`.

## Schrift

- **Archivo** (variabel, `wght` 100–900, `wdth` 62–125) für Überschriften,
  Labels, Buttons, Ziffern; **Inter** für Fließtext. Dateien in `public/fonts/`,
  Preload in `index.html` und `login.html`.
- Überschriften in normaler Breite (`font-stretch: 100%`), schmal nur Ziffern.

| Stufe | Größe | Klasse |
|---|---|---|
| Seitentitel | 30 px, ab `sm` 36 px | `PageHeader` (`bc-headline`, Versalien) |
| Sektion | 20 px | `font-display text-xl font-bold` |
| Kartentitel | 17 px | `font-display text-[1.0625rem] font-bold` |
| Fließtext | 15–16 px | `text-[0.9375rem]` / `text-base` |
| Labels | 11 px | `bc-label` (Versalien, Akzentquadrat), `bc-label--plain` ohne Quadrat |
| Ziffern | – | `bc-number` (schmal, `tabular-nums`) |

## Layout

- Variablen: `--app-header-h`, `--app-dock-h` (inkl. Safe-Area), `--page-gutter`.
  Sticky-Elemente: `top-[var(--app-header-h)]`, Leisten unten:
  `bottom-[var(--app-dock-h)]`. Seiten ohne App-Rahmen (Login, Check-in) setzen
  `--app-header-h`/`--app-dock-h` lokal auf die Safe-Area bzw. `0`.
- Inhalt mobil in einer Spalte, `max-w-2xl` zentriert (auch Verwaltung am Desktop).
- Volle Breite („bluten“): `-mx-[var(--page-gutter)]` (Laufband, Reiterleisten).

### z-Skala

| Ebene | z | Ebene | z |
|---|---|---|---|
| Sticky (Reiter, Filter) | 30 | Sidebar | 60/70 |
| FAB | 45 | Overlays (Sheet, Dialoge) | 100 |
| Kopfzeile, Dock | 50 | Toasts | 200 |
| Banner (Install/Push) | 55 | | |

## Muster

- **Seitenkopf:** `PageHeader` (Eyebrow · h1 · Unterzeile · Aktionen). Rechts
  höchstens ein Primär-Button plus `ActionMenu` für Weiteres.
- **Aktion:** `MemberEventHero` (Laufband, Datumsblock, Countdown, Sticker) –
  identisch für Mitglieder und Verwaltung (`hideStatus`).
- **Reiter:** `Tabs` underline für Seitenbereiche (sticky), segmented für
  Umschalter/Filter. Bei wenigen Reitern `fill`.
- **Listen:** Panel + `divide-y`, Zeile ≥ 44 px, Aktionen als `IconButton`
  mit Namen oder `ActionMenu`.
- **Dialoge:** nur `Sheet` (unten, am Desktop mittig) und `ConfirmModal`.
- **Ganzseiten-Zustände:** `StatusCard` (Check-in, Registrierung).
- **Diagramme:** waagerechte gestapelte Balken mit Legende und Zahlen als Text
  (siehe `StatsChart`), kein Säulenwald.
- **Vokabular:** Dabei · Vielleicht · Absage · Offen (`src/lib/rsvpStatus.ts`).

## Bewegung

Übergänge 150 ms auf Farbe/Transform/Schatten. Laufband und LIVE-Punkt sind
Deko (`aria-hidden`) und stehen bei `prefers-reduced-motion` still.
