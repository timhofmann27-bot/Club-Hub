# JT Broadcast 2.0 – Bausteine

Alle Bausteine liegen in `src/components/ui/` (Import mit relativem Pfad und
ohne Alias, z. B. `../components/ui/Panel`). Regeln und Tokens:
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).

## Flächen & Struktur

### Panel
Grundmodul jeder Seite: Kopf mit Label und Aktion, Ton-Variante, optionaler Akzentbalken.
```tsx
<Panel label="Packliste" action={<Button size="sm" variant="ghost" icon={Plus}>Eintrag</Button>}
       tone="default | raised | accent | success | warning | danger"
       bar="accent | success | warning | danger | info | sport"
       padding="none | sm | md | lg" as="section">
  <ul className="divide-y divide-border">…</ul>
</Panel>
```

### PageHeader
Genau ein `h1` pro Seite. Titel als Versalien-Headline.
```tsx
<PageHeader eyebrow="Verwaltung" title="Mitglieder" subtitle="10 Personen"
            actions={<Button size="sm" icon={Plus}>Neu</Button>} as="h1" />
```

### StatusCard
Ganzseiten-Zustand (Check-in, „Gespeichert“, „Link ungültig“). Symbol über dem Titel.
```tsx
<StatusCard tone="neutral | success | warning | danger" icon={CheckCircle}
            eyebrow="Check-in erfolgreich" title="Eingecheckt!" spin={false} as="h1">
  …Text und ButtonLinks…
</StatusCard>
```

### EmptyState
```tsx
<EmptyState icon={Users} title="Keine Treffer" hint="…" action={<Button size="sm">…</Button>} compact />
```

### Sheet
Einziges Overlay (Portal, unten; am Desktop mittig mit `desktopCenter`). Safe-Area, `max-h-[90dvh]`.
```tsx
<Sheet isOpen={open} onClose={close} title="Fahrt anbieten" desktopCenter lockClose={saving}
       position="bottom">…</Sheet>
```
`BottomSheet` (`src/components/BottomSheet.tsx`) delegiert an `Sheet`. Bestätigungen: `ConfirmModal`.

## Aktionen

### Button / ButtonLink / buttonClasses
```tsx
<Button variant="primary | secondary | outline | ghost | danger | success"
        size="sm | md | lg" icon={Check} iconRight={ArrowRight} block loading={busy}>Speichern</Button>
<ButtonLink to="/shop" variant="secondary" size="sm" icon={ShoppingBag}>Shop</ButtonLink>
<label className={buttonClasses({ variant: 'primary', size: 'sm' })}>…</label>
```
sm/md = 44 px, lg = 48 px. Schrift auf Orange immer `accent-foreground`, auf Status `on-*`.

### IconButton / CountBadge
`label` ist Pflicht (wird `aria-label`).
```tsx
<IconButton icon={Trash2} label="Nachricht löschen" variant="ghost | secondary | primary | danger"
            badge={3} dot />
```

### ActionMenu
„…“-Menü für Zeilen- und Seitenaktionen.
```tsx
<ActionMenu triggerLabel="Aktionen für Lena" align="end"
            items={[{ label: 'Bearbeiten', icon: Edit2, onClick }, { label: 'Löschen', icon: Trash2, danger: true, onClick }]} />
```

## Formulare

### Input / Textarea / Select (`ui/Field`)
Label, Hinweis, Fehler und optionales Icon; immer `text-base`, 44 px hoch. Ohne `id` wird eine erzeugt.
```tsx
<Input id="login-user" label="Benutzername" icon={User} hint="…" error={err} />
<Textarea label="Notiz" rows={3} />
<Select label="Aktion" value={v} onChange={…}><option>…</option></Select>
```
Ohne sichtbares Label `aria-label` setzen.

### Toggle / ToggleSwitch
`role="switch"` mit Label und Beschreibung.
```tsx
<Toggle checked={on} onChange={setOn} label="Tages-Überblick" description="Morgens um 7 Uhr" showLabel />
```

### Tabs
Echte `tablist`-ARIA mit Pfeiltasten.
```tsx
<Tabs label="Bereiche" value={tab} onChange={setTab} variant="underline | segmented" fill idPrefix="profil"
      items={[{ id: 'overview', label: 'Übersicht', icon: Calendar, count: 3, iconOnly: false }]} />
```
`fill`: Reiter teilen sich die Breite, Symbole sind auf dem Handy ausgeblendet.
Mit `idPrefix` müssen passende `role="tabpanel"`-Elemente existieren.

## Anzeigen

### Sticker / stickerClasses
Status- und Typ-Chips (Text + optional Icon, nie nur Farbe).
```tsx
<Sticker tone="neutral | accent | success | warning | danger | info | sport" icon={Check} solid dot>Dabei</Sticker>
```
Status-Mapping zentral: `rsvpMeta(status)` aus `src/lib/rsvpStatus.ts` → `{ label, tone, icon, sentence }`.

### Scoreboard / StatTile
Anzeigetafel; 2–4 Zellen, bei 4 auf dem Handy 2 × 2.
```tsx
<Scoreboard items={[{ label: 'Dabei', value: 3, tone: 'success', icon: CheckCircle, hint: 'von 9' }]} />
```

### DateBadge · Countdown · Ticker · LiveDot
```tsx
<DateBadge date={iso} size="sm | md | lg" highlight />
<Countdown target={iso} isPast={false} label="Los geht’s in" />
<Ticker items={['Sa, 21. Nov', '18:00 Uhr']} badge="JT" live />   // aria-hidden, Deko
<LiveDot />
```

### RsvpControl
Dabei / Vielleicht / Absage.
```tsx
<RsvpControl current={status} onRespond={(s) => …} maybeDisabled={!isMaybeAllowed(date)} compact />
```

### Skeletons · Toaster · PullToRefresh · OfflineBanner
`Skeleton`, `CardSkeleton`, `ListSkeleton`, `PageSkeleton`, `CalendarSkeleton`,
`DetailSkeleton`; `AppToaster withDock` (gemeinsam für App und Login-Bundle);
`PullToRefresh onRefresh`; `OfflineBanner`.

## Seiten-Bausteine außerhalb von `ui/`

| Baustein | Zweck |
|---|---|
| `event-details/MemberEventHero` | Kopf einer Aktion (Mitglied, Verwaltung mit `hideStatus`) |
| `event-details/MemberEventTabs` | sticky Reiterleiste einer Aktion (`fill` für wenige Reiter) |
| `dashboard/RsvpRow` | Einladung als Listenzeile mit Rückmelde-Buttons; `eventHref(inv)` |
| `dashboard/NextActionCard` | „Nächste Aktion“ im Dashboard |
| `admin/EventFormFields` | Felder für „Neue Aktion“/„Bearbeiten“ |
| `AuthShell` / `BrandMark` | Hülle für Login, Registrieren, Zugang anfragen |
| `MembersSubNav` | Reiterleiste Mitglieder · Stützpunkte · Anfragen |
| `StatsChart` | Rückmeldungen je Aktion als gestapelte Balken |
| `admin/MerchPickupsPanel` | JT-Shop: Abholliste einer Aktion (bezahlt/abgeholt) |
| `merch/MerchAdmin` | JT-Shop-Admin im Shop: `PriceSheet`, `NewProductSheet`, `EditProductSheet`, `PhotoInput`, `uploadMerchPhotos` |
| `admin/EventFeedbackPanel` · `admin/DatePollsAdminPanel` | Feedback einer vergangenen Aktion · Terminumfragen verwalten |
| `profile/AppearancePanel` · `profile/MySuggestionsPanel` · `profile/MyStrikesPanel` | Darstellung (besessene Designs/Titel/Banner) · eigene Vorschläge · Abmahnungs-Verlauf |
| `Avatar`, `ProfileBanner` | Initialen/Foto; Calling-Card-Banner (`aria-label="Profilbanner"`) |
