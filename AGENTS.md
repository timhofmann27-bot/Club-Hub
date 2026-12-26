# AGENTS.md – Club-Hub

Diese Datei enth"alt Build-Steps, Konventionen und architektonische Entscheidungen, die f"ur zuk"unftige Agenten relevant sind.

## Build & Development

| Befehl | Zweck |
|--------|-------|
| `npm run dev` | Entwicklung (Vite Dev Server + Express API) |
| `npm run build` | Produktions-Build (`dist/`) |
| `npm start` | Produktionsserver (Node + Express) |
| `npm run typecheck` | TypeScript-Check (`tsc --noEmit`) |
| `npm test` | Unit-Tests (`node --import tsx --test tests/*.test.ts`) |
| `cd tests && npx playwright test --project=chromium` | E2E-Tests (Playwright, Chromium) |

**E2E-Besonderheiten:** `tests/playwright.config.ts` zeigt auf `localhost:8080` und nutzt den **laufenden** Dev-Server via `reuseExistingServer` — vor E2E-Läufen muss also `npm run dev` laufen (Port 8080, nicht 3000/3001!). `tests/e2e/push.spec.ts` testet den Push-Flow (Subscription + SW-Nachrichten) gegen die echte API und räumt seine Test-Subscription selbst auf. `tests/e2e/accessibility.spec.ts` wartet vor dem Axe-Scan, bis die Login-Spalte (`max-w-[400px]` in `AuthShell`) voll eingeblendet ist (sonst falsche Kontrast-Verstöße). Specs, die direkt in `data/data.db` schreiben, öffnen die DB **immer** über `openTestDb()` aus `tests/e2e/helpers/e2eDb.ts` – nur so ist die SQL-Funktion `canonical_login` registriert, ohne die die `persons`-Trigger jedes `INSERT INTO persons` abbrechen. Mehrere E2E-Läufe hintereinander können das Login-Limit (5 Versuche / 15 Minuten) auslösen → Logins antworten mit 429; ein Neustart des Dev-Servers setzt das (In-Memory-)Limit zurück.

**Start-Befehl:** `tsx start.ts` l"adt `.env.local` und importiert `server.ts`. Der Server startet Express und mountet Vite im Dev-Modus oder serviert `dist/` im Produktionsmodus.

## Architektur-Entscheidungen

### Monolith → Modular (API)
Die API war urspr"unglich ein 1219-Zeilen-Monolith in `src/api/index.ts`. Sie wurde aufgeteilt in:
- `src/api/index.ts` – Router-Zusammensetzung (20 Zeilen)
- `src/api/session.ts` – Sitzung, `requireAuth`, `requireFullAdmin`, JWT-Config
- `src/api/helpers.ts` – Rate-Limiting, Audit und gemeinsame Helfer
- `src/api/schemas.ts` – Alle Zod-Schemas + `sanitizeText`
- `src/api/routes/auth.ts` – Anmeldung für alle, 2FA, Passkeys, eigenes Konto, Einladungs-Codes
- `src/api/routes/join.ts` – Registrieren, Team beitreten, Beitrittsanfragen
- `src/api/routes/admin.ts` – Alle Admin-Endpunkte
- `src/api/routes/member.ts` – Alle Public-/Mitglieder-Endpunkte + Google OAuth
- `src/api/routes/push.ts` – Web-Push: Subscription-Endpunkte + `sendNotificationToPerson` / `sendNotificationToAll`
- `src/api/routes/calendar.ts` – Kalender-Endpunkte
- `src/api/routes/teams.ts` – Team gründen, verlassen, löschen; Rollen im Team
- `src/api/routes/finance.ts` – Strafen und Beiträge (Admins und Rollen mit Kassenrecht)

**Wichtig:** Neue API-Endpunkte geh"oren in die entsprechende Route-Datei, NICHT zur"uck in `index.ts`.

### App-Aufbau & Navigation
- **Eine Quelle:** `src/lib/navigation.ts` (`NAV_ITEMS`) speist Seitenmenü (`SwipeSidebar`), Desktop-Leiste, Tastenkürzel, Breadcrumb und die für Mitglieder gesperrten Pfade (`isAdminOnlyPath`). Neue Seiten **nur dort** eintragen; Tests `tests/navigation.test.ts`, E2E `tests/e2e/navigation.spec.ts`.
- **Menügruppen:** App (Aktionen, Kalender, Pinnwand, Shop, Mitglieder, Satzung) · Ich (Mein Profil, Einstellungen) · Verwaltung, nur Admins (Orga-Übersicht).
- **`/` ist für alle das Mitglieder-Dashboard.** Die Verwaltungsansicht ist die eigene Seite **`/orga`** (`src/pages/OrgaPage.tsx`, Bausteine `src/components/orga/`): Vorschläge (`#vorschlaege`), Kennzahlen, Aktionslisten, Terminumfragen, Statistik (`#statistik`), CSV-Export.
- **Aktion anlegen/bearbeiten** überall über `src/components/admin/EventFormSheet.tsx` (Entwurf wird gesichert): schwebender Knopf bzw. `?new=event`, Stift auf der Aktionsseite bzw. `/events/:id?bearbeiten=1`.
- **Abmelden** nur unten im Seitenmenü und in Einstellungen → Konto.
- **Seiten mit Reitern** halten den Reiter in `?tab=` (verlinkbar aus Push/Benachrichtigungen): `/shop?tab=bestellungen|einstellungen`, `/einstellungen?tab=benachrichtigungen|verein`, `/persons?tab=stuetzpunkte|anfragen`.
- **Alte URLs leiten weiter** (in `src/App.tsx` bzw. `Dashboard.tsx`): `/stats` → `/orga#statistik`, `/admin/suggestions` → `/orga#vorschlaege`, `/?admin=1` → `/orga`, `/?bearbeiten=<id>` → Aktionsseite, `/admin/shop` → `/shop?tab=bestellungen`, `/persons/requests` und `/registration-requests` → `/persons?tab=anfragen`, `?ansicht=stuetzpunkte` → `?tab=stuetzpunkte`, `/einstellungen?tab=system` → Verein, `/strafenkatalog` → `/satzung`.
- `AdminLayout` rendert die Seite mit `useOutlet()` (nicht `<Outlet />`) in der Übergangs-Animation – sonst zeigt die ausblendende Seite schon die neue Route (doppelte Dialoge).
- **Einstellungen** (`src/pages/SettingsPage.tsx`, Reiter in `src/components/settings/`): Konto (Anmeldename, Passwort, Fingerabdruck, 2FA, Abmelden, Konto löschen – für alle gleich) · Benachrichtigungen (Nicht stören, Push-Schalter) · Verein, nur Admins (Name, Terminarten, Admins, Einladungs-Links, Level, automatische Erinnerungen, Backups).
- **Profil = wer ich bin** (`src/pages/MemberProfile.tsx`, Reiter in `src/components/profile/`): für Mitglieder und Admins gleich (Admins über `admin_users.person_id`); Name, Bild, Bio, Interessen, Level, Darstellung, Rangliste.
- **Mitglieder** (`src/pages/Persons.tsx`, Reiter in `src/components/persons/`): Mitglieder · Stützpunkte · Anfragen (die letzten beiden nur Admins; „Anfragen“ nur, solange es Beitrittsanfragen oder alte Zugangsanfragen gibt).

### Auth-Middleware
- **Ein Konto pro Mensch** in `data/accounts.db` (`src/db/accounts.ts`, `src/services/accountService.ts`): Anmeldename, Passwort, Google, 2FA, Passkeys, Sperren, Abmeldungen. `persons` ist nur noch das Profil im Team, verbunden über `memberships`. Tests: `tests/accounts.test.ts`.
- **Admin ist eine Rolle im Team**, kein eigenes Konto: Admin ist, wer eine Zeile in `admin_users` mit seiner `person_id` hat. Rolle immer über `req.role`/`req.admin` prüfen, **nie** am Vorhandensein eines Cookies.
- `requireAuth` (= `requirePersonAuth`) – prüft die Sitzung `club_hub_session` und setzt `req.account`, `req.person`, `req.admin`, `req.role`; `requireFullAdmin` – nur Admins. Alles in `src/api/session.ts`.
- Sitzungen verlängern sich bei Nutzung (Mitglieder 30 Tage, Admins 7 Tage). Ein Passwortwechsel meldet alle anderen Geräte ab (`sessions_valid_from`).
- Alte Cookies (`vereinsrunde_admin_token`, `vereinsrunde_person_token`) gelten weiter und werden beim ersten Aufruf umgetauscht.
- **Bestehende Zugänge übernimmt `importTeamAccounts`** beim Öffnen eines Teams (mehrfach ausführbar). Zugangsdaten werden nach `persons`/`admin_users` zurückgespiegelt (`mirrorCredentials`), damit die vorige Version im Notfall weiterläuft. Zugangsdaten nur über `accountService` ändern, nie direkt in diesen Tabellen.
- `loginLimiter` – Rate-Limiting auf Login-Endpunkten (5 Versuche / 15 Minuten)
- `apiLimiter` (alle `/api`-Routen außer `/api/health`) – **angemeldet 600 / 15 Minuten pro Konto** (`account:<id>` aus dem *geprüften* JWT), **anonym 200 / 15 Minuten pro IP**; Schlüssel/Werte in `src/lib/apiRateLimit.ts` (Tests `tests/apiRateLimit.test.ts`). Grund: Mitglieder im selben WLAN teilten sich sonst ein Budget.
- **Client: 429/5xx ist kein Logout.** `AuthContext` meldet nur bei 401/403 ab (bei 429/5xx kurz erneut fragen, Nutzer bleibt angemeldet); `MemberProfile` zeigt dann „Erneut laden“ statt `/login`. Dock-Badges (`useDockBadges`) fragen erst nach dem Login und nicht bei verstecktem Tab bzw. auf der Pinnwand.

### Registrieren & Beitreten
- **Erst Konto, dann Team:** `/register` legt ohne Code nur ein Konto an, Startseite ist dann `/beitreten` (`src/pages/JoinTeam.tsx`). Einladungs-Link: `/beitreten/<code>`; `/register?code=` gilt weiter und tritt gleich mit bei. Logik `src/services/registrationService.ts`, Routen `src/api/routes/join.ts`, Tests `tests/joinTeam.test.ts`.
- `GET /api/auth/check` liefert ohne Team `{ user: null, account }`. `requireAccount` verlangt nur ein Konto; **alles, was Teamdaten liest, braucht `requireAuth`**.
- Einladungen (`invites`, Einstellungen → Verein) mit `needs_approval` und Namensgleichheit mit einem Profil ohne Konto führen zu einer Beitrittsanfrage (`join_requests` in `accounts.db`), zu bestätigen unter Mitglieder → Anfragen.
- Namen sind nur **im Team** eindeutig, Anmeldenamen über alle Konten (`isLoginNameFree`).

### Mehrere Teams
- Jede Anfrage nennt ihr Team im Kopf `X-Team` (setzt `src/lib/fetchIntercept.ts`), bei Bildern und Links per `?team=` (`withTeam(url)` am Server). `teamContext` prüft jedes Mal die Mitgliedschaft; fremde und unbekannte Teams geben 404. Ohne Angabe gilt Team 1, nur `/auth/check` weicht auf das erste eigene Team aus.
- Gewähltes Team im Browser: `src/lib/teamSelection.ts`. Entwürfe, Zwischenspeicher und Offline-Warteschlangen immer je Team ablegen; Nachsenden geht an das Team, in dem der Eintrag entstand.
- `getTeamDb(id)` legt nie eine Datei an, das macht nur `createTeamDb`. Links ohne Anmeldung (Kalender-Abo, Gast-Link) finden ihr Team über `findTeamWith`. Check-in-Codes tragen `&team=`.
- **Gründen** (`src/services/teamService.ts`, Seite `/team-gruenden`): nur Admins von Team 1, mit `TEAM_CREATION=everyone` alle Konten.
- **Verlassen/Entfernen** lässt das Konto bestehen; der letzte Admin kann nicht gehen. **Team löschen** verschiebt den Ordner nach `data/teams-deleted/`, nach 30 Tagen wird er endgültig entfernt. Team 1 ist nicht löschbar.
- „Passwort vergessen“ geht an die Admins des Teams, bei Konten in mehreren Teams nur an Team 1 – ein Trainer darf nie an ein Konto kommen, das auch woanders gilt.
- Push nennt das Team (Titel, `?team=`) nur bei Konten mit mehreren Teams.
- **Rollen** (`team_roles`, `person_roles`): Trainer, Schatzmeister … frei benannt; einziges Recht ist `can_finance` (Strafen, Beiträge) über `requireFinance`. Admins dürfen das immer. Anlegen unter Einstellungen → Verein, vergeben unter Mitglieder.

### Google-Anmeldung
- Freiwillig neben Passwort/Passkey. Server-Flow (Authorization Code + PKCE + nonce) in `src/services/googleOAuth.ts`, Routen `src/api/routes/googleAuth.ts` unter `/api/public/auth/google`. **Kein** Google-Skript im Browser – CSP bleibt deshalb unverändert.
- Weiterleitungs-URI in der Google Cloud Console: `https://<domain>/api/public/auth/google/callback`.
- **Unbekannte Google-Konten treten nie automatisch bei** und werden nie über die E-Mail zugeordnet (Profil-E-Mails sind ungeprüft): Konto anlegen auf `/register?google=1` (ins Team erst mit Einladungs-Code) oder Verknüpfen unter Einstellungen → Konto (`GooglePanel`). Registrierung für Passwort und Google gemeinsam in `src/services/registrationService.ts`.
- „Hat ein Konto“ in Mitgliederlisten immer über `HAS_APP_ACCOUNT_SQL` (`src/api/helpers.ts`), nie nur nach `password_hash` filtern.
- In der Android-App ausgeblendet (Google sperrt WebViews). Tests: `tests/googleAuth.test.ts`.

### Terminarten & Vorlagen
- Jeder Verein hat eigene Terminarten (Training, Spiel, Probe …). Katalog, Vorlagen (Fußball, Musik, Outdoor …) und Prüfung in `src/lib/eventTypes.ts`, gespeichert als JSON in `system_settings.event_types`. **Keine Typ-Enums im Code**; Auswahl über `selectableEventTypes`, Anzeige über `eventTypeLabel`/`eventTypeTone`.
- `event` („Termin“) gibt es immer. Abgewählte Arten bleiben mit `active: false` gespeichert, damit alte Termine ihren Namen behalten.
- Ersteinrichtung: `ClubSetupSheet` meldet sich bei Admins einmal auf `/` („Später“ gilt dauerhaft auf dem Gerät), danach nur Einstellungen → Verein → Terminarten.
- API: `GET /api/public/event-types`, `PUT /api/admin/event-types`. Erfolge und Pinnwand-Kategorie „Demo“ erscheinen nur zu genutzten Arten. Tests: `tests/eventTypes.test.ts`.

### Datenbank
- SQLite via `better-sqlite3` mit WAL-Modus
- **Eine Datenbankdatei pro Team** (`src/db/teams.ts`, Plan `docs/PLAN_TEAMS.md`): Team 1 (der ursprüngliche Verein) liegt in `data/data.db`, `data/photos`, `data/merch`; weitere unter `data/teams/<id>/` mit gleichem Aufbau.
- `db` aus `src/db/index.ts` zeigt auf das Team der laufenden Anfrage und **wirft ohne Team-Kontext**. Nie auf Modulebene benutzen und Statements nie dort zwischenspeichern. API: Middleware `teamContext` (`src/api/session.ts`), Hintergrundjobs: `forEachTeam`, Skripte/Tests: `runInTeam` oder `getTeamDb(id)`.
- Bilder- und Backup-Ordner nur über `teamFilesDir()`/`teamBackupDir()`, nie `data/...` fest verdrahten.
- Tests: `tests/teams.test.ts`, Trennung über HTTP `tests/multiTeam.test.ts` (**neue Bereiche der API dort in die Routenliste eintragen**).
- Migrationen stehen in `src/db/schema.ts` (`initSchema`, läuft je Team beim Öffnen) und sind idempotent (try/catch mit `duplicate column name`-Check)
- **Niemals** Schema-Dateien l"oschen oder Migrationen zur"uckdrehen ohne Backup

### Web-Push & Offline
- Service Worker: `src/sw.ts` (injectManifest via `vite-plugin-pwa`), Push-Handler + notificationclick sind dort implementiert; `public/sw.js` ist der Build-Artefakt
- Subscription-Endpunkte unter `/api/push/*`, VAPID-Keys ausschließlich aus Env (nie hardcoden – siehe `tests/vapidEnv.test.ts`)
- `sendNotificationToPerson`/`sendNotificationToAll` in `src/api/routes/push.ts`; ungültige Subscriptions (404/410) werden automatisch gelöscht
- Offline-Fallback für das Dashboard: `src/lib/offlineDashboard.ts` (stale-while-revalidate, wird beim Logout geleert)
- `src/lib/pushEvents.ts` – reicht SW-Nachrichten (`jt-push-received`, `jt-navigate`) als window-Events weiter; `usePushRefresh` triggert stille Reloads im offenen Fenster
- Tages-Überblick: `src/services/dailyDigestService.ts` (DB/Sender/Zeit injizierbar – Tests in `tests/dailyDigest.test.ts`)

## Code-Konventionen

### Imports
- Pfad-Aliase werden NICHT verwendet (kein `@/components/...`)
- Relative Pfade: `../components/...`, `../../db/index.ts`
- Extension `.ts` wird in Imports mitgeschrieben (f"ur Node `--experimental-strip-types`)

### Styling (Club-Hub)
- Tailwind CSS v4 (keine `tailwind.config.js` mehr nötig); Tokens im `@theme`-Block von `src/index.css`
- Regeln und Tokens: `docs/DESIGN_SYSTEM.md`, Bausteine: `docs/COMPONENTS.md`
- **Neue UI aus `src/components/ui/` bauen** (Panel, PageHeader, Button, IconButton, Input/Select/Textarea, Tabs, Sticker, Sheet, StatusCard …), keine handgebauten Karten/Modals/Tabs
- Mobile-First, Standard hell mit Indigo als Aktionsfarbe, Grün nur für Zusagen/Erfolg, Shop-Themes dunkel; alle Farben über Tokens (keine Hex-Werte, kein `zinc-`/`slate-`/`amber-`/`red-500`/`text-white` auf Statusfarben). Ausnahme: Shop-Artwork in `src/lib/shopCatalog.ts`
- Shop-Themes definieren den kompletten Token-Satz; `tests/themeContrast.test.ts` prüft Vollständigkeit und WCAG AA
- Text ≥ 11 px (`text-micro`), Touch-Targets ≥ 44 px, Radius nur `rounded-xs`…`rounded-xl` (4–12 px)
- Inputs/Selects/Textareas mit `text-base` (16 px) für iOS-No-Zoom – auch ab `sm`
- Overlays nur über `ui/Sheet` bzw. `ConfirmModal`; Status nie nur über Farbe; keine Emojis in UI/Toasts
- Sticky-Elemente unter `top-[var(--app-header-h)]`, Leisten über `bottom-[var(--app-dock-h)]`
- Diagramme: vor neuem Chart das Muster aus `src/components/StatsChart.tsx` nutzen (Legende + Zahlen als Text)

### Sicherheit
- **XSS:** Alle Text-Eingaben durch `sanitizeHtml(..., {allowedTags: [], allowedAttributes: {}})` in Schemas
- **Auth:** JWT in HttpOnly-Cookies, `secure: true`, `sameSite` je nach Umgebung
- **Rate-Limiting:** `express-rate-limit` auf API-Level und Login-Level
- **Account-Lockout:** 5 Fehlversuche = 30 Minuten Sperre
- **Passwort-Hashing:** bcryptjs mit Salt-Rounds 10

## Wichtige Dateien

| Datei | Zweck |
|-------|-------|
| `server.ts` | Express-App-Einstieg |
| `start.ts` | L"adt `.env.local`, startet Server |
| `src/db/schema.ts` | Schema + alle Migrationen |
| `src/db/index.ts` / `teams.ts` | DB-Verbindung und Kontext pro Team |
| `src/db/accounts.ts` | Konten aller Teams (`data/accounts.db`) und Übernahme alter Zugänge |
| `src/api/session.ts` | Sitzung und Rollen, JWT_SECRET-Validierung (prozess-beendend bei Fehlen!) |
| `src/api/schemas.ts` | Zentralisierte Zod-Validierung |
| `src/sw.ts` | Service Worker (Precache + Push/notificationclick) |
| `src/services/reminderService.ts` | Frist-Erinnerungen (In-App + Web-Push) |
| `src/services/dailyDigestService.ts` | Tages-Überblick (morgendlicher Push) |
| `src/pages/CheckinScanner.tsx` | QR-Scanner „Vor Ort einchecken“ für alle (kein Menüpunkt; Einstieg über die Dashboard-Karte am Aktionstag und das QR-Symbol auf der Aktionsseite, Admins zeigen den QR unter „Check-in vor Ort“); Kamera via `src/hooks/useQrScanner.ts` + `src/lib/qrCamera.ts` (jsQR lazy in `src/lib/jsqrDecode.ts`). Braucht `camera=(self)` in `src/api/permissionsPolicy.ts` und HTTPS/localhost |
| `src/vite-env.d.ts` | Vite-Types f"ur `import.meta.env` |

## Umgebungsvariablen

```bash
# KRITISCH – muss in Production gesetzt sein
JWT_SECRET=<64+ zuf"allige Zeichen>

# KRITISCH für Web-Push – ohne diese beendet sich der Server (process.exit(1))
# Neues Paar erzeugen: npx web-push generate-vapid-keys
VAPID_PUBLIC_KEY=<VAPID Public Key>
VAPID_PRIVATE_KEY=<VAPID Private Key>

# Optional – Google-Anmeldung (nur mit beiden Werten sichtbar)
GOOGLE_CLIENT_ID=<Client-ID>
GOOGLE_CLIENT_SECRET=<Client-Secret>

# Optional – wer Teams gründen darf: leer = nur Admins von Team 1, everyone = alle Konten
TEAM_CREATION=

# Server
PORT=3000
NODE_ENV=production
```

## Deploy (Live)

**Deploy-Branch ist `master`** (lokal = `origin/master`). Alle Feature-Arbeit wird auf `master` gemergt und von dort deployed; es gibt keinen separaten Deploy-Branch. Vor einem Live-Deploy in dieser Reihenfolge:

1. **DB-Backup:** `node scripts/backup-db.js`
2. **Env prüfen:** `JWT_SECRET` + `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` müssen in der Production-Umgebung gesetzt sein — der Server beendet sich sonst beim Start (`process.exit(1)`)!
3. **Bauen:** `npm run build` (erzeugt `dist/` inkl. `dist/sw.js`)
4. **Starten:** `npm start` (serviert `dist/` im Produktionsmodus)
5. **Smoke-Test** (siehe unten)

## Backup

Vor jedem Deploy oder DB-Schema-Update:
```bash
node scripts/backup-db.js
```
Sichert die Konten (`backups/accounts-<timestamp>.db`) und alle Teams: `backups/data-<timestamp>.db` und Bilder in `backups/files-<timestamp>/` (Team 1), weitere unter `backups/teams/<id>/`. Je Team bleiben die letzten 10 Stände.

## Club-Hub (echte Artikel)

Verkauft echte Artikel (Sticker, Anstecker, Shirts …); die App nimmt nur Bestellungen auf, **bezahlt wird bei der Abholung**.
- **Ablauf:** Mitglied bestellt verbindlich (optional Coins als Rabatt) → Bestellungen sammeln sich offen → Verwaltung schließt eine Sammelbestellung ab (Druckliste/CSV) → „Ware ist da“ mit Ausgabe-Aktion (In-App + Push an alle Besteller) → auf der Aktionsseite „Shop-Abholungen“ bezahlt/abgeholt abhaken. Storno nur durch die Verwaltung, eingesetzte Coins werden zurückgebucht.
- **Eine Shop-Seite** `/shop` (`src/pages/ShopPage.tsx`): Reiter Artikel · Meine Bestellungen, für Admins zusätzlich Bestellungen (`src/components/merch/ShopOrdersAdmin.tsx`) und Coins (`ShopSettingsAdmin.tsx`). Die frühere Seite `/admin/shop` leitet auf `/shop?tab=bestellungen` um.
- **API:** `src/api/routes/merch.ts`, eingehängt unter `/api/public/merch` und `/api/admin/merch` (vor `/public` bzw. `/admin`).
- **Tabellen:** `merch_products`, `merch_product_images` (max. 4 Fotos, `image_file` spiegelt das Hauptfoto), `merch_orders`, `merch_order_items`, `merch_batches`; Bilder in `data/merch/`.
- **Artikel pflegen Admins direkt im Shop** (`/shop`, Handy zuerst): Kamera-Symbol auf der Karte = Foto hinzufügen, Preis antippen = Preis ändern, „+ Artikel“ = Foto → Name → Preis; Bearbeiten im Detail-Sheet. Bausteine in `src/components/merch/MerchAdmin.tsx`. Fotos werden vor dem Upload mit `compressImage` verkleinert (Upload-Limit 5 MB). Vorschauen als `data:`-URL – die CSP (`img-src`) erlaubt kein `blob:`.
- **Foto-Darstellung:** Pro Foto `fit` (`contain` = ganzes Foto, Standard; `cover` = Ausschnitt) plus `pos_x`/`pos_y`/`zoom` in `merch_product_images`. Admin: Foto im Bearbeiten-Sheet antippen → „Foto anpassen“ (ziehen + Zoom-Regler), `PUT /api/admin/merch/products/:id/images/:imageId/view`. Anzeige immer über `ProductPhoto` (`src/components/merch/ProductPhoto.tsx`), Logik in `src/lib/merchPhoto.ts` (Tests `tests/merchPhoto.test.ts`).
- **Coins:** `src/lib/merchPricing.ts` (`calcOrder`, Client + Server, Server rechnet verbindlich mit DB-Preisen). Einstellungen in `system_settings`: `merch_coin_rate` (Coins pro €, Start 100), `merch_coin_max_percent` (Start 50), `merch_payment_hint`. Buchungen in `coin_transactions` (`earn_login`, `earn_checkin`, `spend_merch`, `refund_merch`).
- **Alter virtueller Shop** (Themes, Titel, Banner, Mystery-Box, Tausch) ist entfernt; Gekauftes bleibt und lässt sich unter Profil → Ändern → „Darstellung“ wechseln (`GET /api/public/shop/owned`, `POST /api/public/shop/equip`). Alte Tabellen bleiben unangetastet.

## Satzung: Regeln, Strafen, Beiträge

Seite `/satzung` (`src/pages/SatzungPage.tsx`, Reiter in `src/components/satzung/`): Regeln · Strafen · Beiträge (die letzten beiden mit Kassenrecht) · Für mich (`?tab=meine`).
- **Beiträge:** `dues` (Titel, Betrag, Fälligkeit) und `due_payments` je Mitglied `open`/`paid`/`waived`; Logik `src/services/duesService.ts`, API `/api/admin/dues`, eigene Sicht `/api/public/my-dues`. Erinnern höchstens einmal am Tag. Bezahlt wird außerhalb der App. Tests: `tests/dues.test.ts`.

### Strafenkatalog & Strafen

Strikes (Punkte-Abmahnungen) sind abgeschafft. Stattdessen gibt es **Strafen**: ein Eintrag aus dem Strafenkatalog plus optional **entweder** eine **Sachstrafe** (Freitext, `in_kind_penalty`) **oder** eine **Geldstrafe** (`amount_cents`, 1 ct … 1.000 €; nie beides, `penaltyCatalogSchema` prüft das), **ohne Punkte**. Logik/Anzeige in `src/lib/penaltyCatalog.ts` (`penaltyKind`, `penaltyDetail`, `describePenalty`, `penaltyStatusLabel` – „Bezahlt“ statt „Erledigt“ bei Geld, `sumOpenMoney`), Baustein `src/components/PenaltyDetail.tsx`. Alte Freitexte, die nur ein Betrag mit € sind („10€“), wandelt `src/db/schema.ts` einmalig in `amount_cents` um (`parseEuroPenaltyText`; „10“ ohne € bleibt Text). Offene Summe: Reiter „Strafen“ (Admin) und „Noch zu zahlen“ in „Meine Strafen“. Mitglieder sehen nur aktive Katalogeinträge, lesend – die Route ist absichtlich **nicht** `adminOnly` in `src/lib/navigation.ts`.
- **Katalog:** Tabelle `penalty_catalog` (Titel eindeutig, `is_active` = „Sichtbar“, `sort_order`). Die alte Spalte `points` bleibt stehen, wird aber nicht mehr gelesen/geschrieben. Admin-CRUD `/api/admin/penalty-catalog` (`requireFullAdmin`, Audit `PENALTY_CATALOG_*`), Lesen `/api/public/penalty-catalog`; Logik `src/services/penaltyCatalogService.ts`.
- **Vergeben** nur aus dem Katalog: Knopf „Vergeben“ an aktiven Einträgen → Sheet mit `MemberMultiSelect` (`src/components/MemberMultiSelect.tsx`), Aktion und Notiz optional. `POST /api/admin/penalties` → je Person In-App-Benachrichtigung + Push (`critical`, Kategorie `penalties`), Audit `PENALTY_ISSUED`.
- **Tabelle `penalties`:** Titel + Sachstrafe/Betrag als **Snapshot** (spätere Katalogänderungen ändern vergebene Strafen nicht, `catalog_id` → `ON DELETE SET NULL`), Notiz verschlüsselt (`encrypt`), `status` `open` → `done` („Erledigt“) bzw. `revoked` („Aufheben“ bei Fehlvergabe), `resolved_at`/`resolved_by_admin_id`. `GET /api/admin/penalties?status=open|done|all`, `PATCH /api/admin/penalties/:id` (Audit `PENALTY_STATUS`). Logik `src/services/penaltyService.ts`, Schemas `issuePenaltySchema`/`penaltyStatusSchema`.
- **Mitglied:** `GET /api/public/my-penalties` (offen + erledigt, nie aufgehoben) → „Meine Strafen“ im Profil (`src/components/profile/MyPenaltiesPanel.tsx`) und Hinweis „Offene Strafe“ im `DashboardHeader`, solange etwas offen ist (auch im Offline-Cache, Key `club-hub-dashboard-cache-v2`).
- **Alte Strikes:** Tabelle `strikes` bleibt unangetastet, wird aber nirgends mehr angezeigt; alle `/strikes`-Routen, `active_strikes_count` und die Strike-Dialoge in `Persons.tsx` sind entfernt.
- Tests: `tests/penaltyCatalog.test.ts`, `tests/penalties.test.ts`, E2E `tests/e2e/penalty-catalog.spec.ts`.

## Level

Ein Level je 100 Punkte (`persons.xp`), Anzeige auf Dashboard, Profil und Rangliste. Den früheren Rang aus Erfolgen („Rekrut“ …) und das selbst gewählte Erfahrungslevel gibt es nicht mehr; Erfolge und Coins bleiben.
- **Pro Verein abschaltbar:** `system_settings.levels_enabled` (`'0'` = aus), Schalter unter Einstellungen → Verein. Ausgeschaltet liefert die API kein `xp` und eine leere Rangliste – die Oberfläche zeigt Level nur, wenn `xp` eine Zahl ist. Punkte laufen unsichtbar weiter.
- **Punkte, die man wiederholt auslösen könnte,** über `awardXPOnce` vergeben (`xp_awards`), sonst über `awardXP` (`src/api/helpers.ts`). Keine XP-Zahlen in Toasts oder Hinweistexte schreiben. Tests: `tests/levels.test.ts`.

## Wischen zum Navigieren (Handy)

`src/lib/swipeNav.ts`, eingehängt in `AdminLayout` (`useSwipeNavigation` auf `<main>`, `touch-pan-y`):
- Seiten mit Haupt-Reitern `<Tabs swipeable>` → nächster/vorheriger Reiter; am Rand bzw. ohne Reiter auf Dock-Seiten → Aktionen ↔ Kalender ↔ Pinnwand (`DOCK_PATHS`). Nach rechts ohne Ziel davor (z. B. auf Aktionen oder am ersten Reiter) öffnet das Seitenmenü schon während des Wischens. Bei Wisch-Wechseln ist die normale Seiten-Animation aus; die Reinanimation wartet, bis die neue Seite gerendert ist (sonst blitzt die alte auf). Der Inhalt folgt dem Finger, rastet ein (> 28 % Breite oder Schnipser) oder federt zurück; `prefers-reduced-motion` ohne Animation.
- **Nur einen** Tabs-Satz pro Seite `swipeable` machen (die Haupt-Reiter, nicht Filter). Aktuell: Aktion (`MemberEventTabs`), Profil, Shop, Einstellungen, Mitglieder (nur Admins), Pinnwand, Strafenkatalog (nur Admins).
- Wischen startet nicht: am linken Rand (≤ 28 px, gehört `swipeBack`), bei offenem Dialog (`[role=dialog][aria-modal]`), in Eingabefeldern, Karten, waagerecht scrollbaren Bereichen oder Elementen mit `data-no-swipe` (z. B. Kalender-Wochenansicht, die selbst blättert).
- Entscheidungslogik `resolveSwipe`/`shouldCommit` getestet in `tests/swipeNav.test.ts`.

## Konto löschen (DSGVO)

Einstellungen → Konto → „Konto löschen“ (`src/components/profile/DeleteAccountPanel.tsx`) → `DELETE /api/public/profile` mit `{ password, confirm: 'LÖSCHEN' }` (Passwort entfällt bei reinen Google-Konten; Admins bestätigen mit dem Admin-Passwort, falls kein Mitglieds-Passwort).
- Logik in `src/services/accountDeletion.ts` (`deletePersonAccount`, DB injizierbar, Tests in `tests/accountDeletion.test.ts`).
- **Grabstein statt DELETE:** Die Person bleibt als „Ehemaliges Mitglied“ mit `persons.deleted_at` stehen, alle persönlichen Felder werden geleert. Ein echtes DELETE würde per Fremdschlüssel auch Nachrichten, Fotos und Kommentare löschen – diese bleiben bewusst anonym erhalten.
- Gelöscht: Coins, Käufe, Abmahnungen, Strafen, Push, Passkeys, Benachrichtigungen, Stimmen, Reaktionen, Fahrten, Vorschläge, Gruppen; offene Shop-Bestellungen werden storniert (Verwaltung wird benachrichtigt). Admin-Zugang wird mitgelöscht, außer es ist der letzte Admin.
- **Neue Personenlisten immer mit `deleted_at IS NULL` filtern** (Verwaltung, Rangliste, Statistik, Profil-Ansicht sind es bereits); `requireAuth`/`requirePersonAuth` lassen gelöschte Konten nicht mehr durch.

## Nutzungsbericht (Gamification)

Nur lesend (`readonly: true`), zählt Shop-Käufe, Mystery-Box, Verkäufe, Geschenke, Tausch, Coins, Erfolge und ausgerüstete Items – gesamt und im Zeitraum:
```bash
node scripts/usage-report.js                      # data/data.db, letzte 90 Tage
node scripts/usage-report.js --days 30            # anderer Zeitraum
docker exec vereinsrunde-app node scripts/usage-report.js   # im laufenden Container
```

## Was NIEMALS ge"andert werden sollte

1. **Bestehende API-Routen** ohne R"uckw"artskompatibilit"at pr"ufen
2. **SQLite-Schema** ohne Migration in `src/db/schema.ts`
3. **JWT_SECRET** in einer laufenden Instanz (alle Sessions werden ung"ultig)
4. **Cookie-Settings** (`httpOnly`, `secure`, `sameSite`) – diese sind absichtlich streng

## Smoke-Test nach Deploy

1. Web-Push checken: In den Einstellungen Benachrichtigungen aktivieren → Subscription anlegen → Push kommt an (neuer Schritt!)
2. Als Admin und als Mitglied anmelden (`/login`, dieselbe Anmeldung für alle)
3. Google Sign-In (falls konfiguriert)
4. Event erstellen/bearbeiten (Datum-Validierung pr"ufen)
5. Einladungs-Link erzeugen, in einem privaten Fenster öffnen, Konto anlegen und beitreten (Testkonto danach löschen); einmal mit „Beitritt erst bestätigen“
6. Als Mitglied in der App (Dashboard oder Aktionsseite) R"uckmeldung geben – es gibt keine öffentlichen Einladungslinks mehr; `/invite/<token>` leitet eingeloggt zur Aktion weiter
7. Nachricht im Event posten
8. In Umfrage abstimmen
9. Satzung: als Admin Eintrag anlegen → „Vergeben“ an ein Test-Mitglied → als Mitglied Hinweis „Offene Strafe“ auf dem Dashboard und „Meine Strafen“ im Profil prüfen → als Admin im Reiter „Strafen“ „Erledigt“ (Test-Strafe danach über „Aufheben“ entfernen)
10. Club-Hub: Testartikel bestellen (mit Coins) → als Admin unter `/shop` Reiter „Bestellungen“ Sammelbestellung abschließen → „Ware ist da“ → auf der Aktionsseite bezahlt/abgeholt abhaken (Testbestellung danach stornieren)
11. Navigation: Seitenmenü als Mitglied (App + Ich) und als Admin (+ Orga-Übersicht); `/orga` lädt, alter Link `/stats` landet in der Statistik
12. Mobile-Ansicht pr"ufen (Zoom, Touch-Targets)
