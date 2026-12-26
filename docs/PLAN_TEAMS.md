# Plan: Erst Konto, dann Team

Stand: 26.12.2026 · Etappe 1 bis 4 sind live, 5 ist offen.

## Ziel

- Jeder legt sich ein Konto an, mit Passwort oder Google. Dafür braucht man keinen Schlüssel.
- Ein neues Konto ist in keinem Team und sieht nur „Team beitreten“ und „Team gründen“.
- Der Trainer verschickt einen Link oder Code. Damit tritt man dem Team bei.
- Ein Konto kann in mehreren Teams sein und zwischen ihnen wechseln.
- Alle Teams laufen auf einer Domain. Selbst hosten bleibt möglich.

## So fühlt es sich an

**Spieler:** Link vom Trainer öffnen → „Mit Google anmelden“ → „FC Musterstadt beitreten?“ → drin. Wer schon ein Konto hat, tippt nur auf „Beitreten“.

**Trainer:** Konto anlegen → „Team gründen“ → Name und Vorlage (Fußball, Musik …) wählen → Link in die Gruppe schicken.

**Mehrere Teams:** Der Teamname steht oben im Seitenmenü, ein Tipp darauf öffnet die Auswahl. Wer nur ein Team hat, sieht keinen Umschalter.

## Ausgangslage

Vor dem Umbau kannte die App genau einen Verein. Die Datenbank hat 52 Tabellen, und rund 500 Stellen im Code greifen darauf zu, ohne nach Verein zu unterscheiden. Konto und Mitgliedschaft sind dasselbe (`persons`), Admins stehen zusätzlich in `admin_users`.

## Entscheidung: eine Datenbankdatei pro Team

| | Gemeinsame Datenbank mit `team_id` | Eine Datei pro Team |
|---|---|---|
| Umbau | alle rund 500 Zugriffe und fast alle Tabellen | Verbindung, Anmeldung, Hintergrundjobs |
| Fehlerfolge | eine vergessene Bedingung zeigt fremde Daten | Abfragen erreichen nur die geöffnete Datei |
| Team löschen/exportieren | viele Tabellen | eine Datei plus Bilderordner |
| Auswertung über alle Teams | einfach | muss Dateien einzeln öffnen |
| Datenbank-Updates | einmal | einmal pro Team |

**Gewählt: eine Datei pro Team.** Die Trennung ist strenger, und der größte Teil des Codes bleibt, wie er ist. Der Preis sind Updates und Backups über viele Dateien; bei sehr vielen Teams muss man das neu bewerten.

```
data/
  accounts.db            Konten, Teams, Mitgliedschaften, Einladungen, Passkeys, Push
  data.db  photos/  merch/    Team 1 (heutiger Verein), bleibt am alten Ort
  teams/<team-id>/
    data.db              gleiches Schema: Termine, Strafen, Shop …
    photos/  merch/
```

Team 1 zieht bewusst nicht um: So braucht das Update keinen Dateiumzug, und die vorige Version der App läuft im Notfall weiter mit denselben Daten.

### accounts.db

| Tabelle | Inhalt |
|---|---|
| `accounts` | Anmeldename, Passwort-Hash, Google-ID, Name, Sperre nach Fehlversuchen |
| `teams` | ID, Name, Status |
| `memberships` | Konto ↔ Team, zugehörige `person_id` im Team. Die Admin-Rolle steht im Team selbst (`admin_users`) |
| `team_invites` | Code (nur als Hash), Team, Ablauf, maximale Nutzungen, widerrufen |
| `join_requests` | Beitrittsanfrage eines Kontos, Status |
| `password_reset_requests` | „Passwort vergessen“, je Team |
| `passkeys`, `push_subscriptions`, `revoked_sessions` | gehören zum Konto, nicht zum Team |

`persons` bleibt in jedem Team als Mitgliedsprofil. So funktionieren alle bestehenden Verknüpfungen weiter.

### Zugriff auf das richtige Team

1. Die Sitzung enthält nur das Konto.
2. Jede Anfrage nennt ihr Team (Header; bei Bildern und Links im Pfad). Der Server prüft die Mitgliedschaft jedes Mal in `accounts.db`.
3. Danach läuft die Anfrage im Kontext dieses Teams (`AsyncLocalStorage`), `db` zeigt auf dessen Datei.
4. **Ohne Team-Kontext wirft `db` einen Fehler.** Es gibt nie ein Ersatz-Team.

Das Team steht in der Anfrage und nicht im Cookie, damit zwei Browser-Tabs mit verschiedenen Teams sich nicht in die Quere kommen.

## Etappen

Jede Etappe wird einzeln getestet und kann einzeln live gehen.

**1. Fundament (unsichtbar).** `src/db/index.ts` in „Datei öffnen und migrieren“ und „aktuelles Team“ teilen. Der heutige Verein wird Team 1. Erinnerungen und Tages-Überblick laufen je Team, Bilder liegen beim jeweiligen Team, das Backup umfasst alle Dateien und die Bilder.
*Fertig, wenn:* alle bestehenden Tests laufen und ein neuer Test mit zwei Teams keine fremden Daten findet.

**2. Konten.** `accounts.db`, Übernahme der bestehenden Mitglieder und Admins, neue Sitzung, Anmeldung mit Passwort, Google und Passkey. Admin ist danach eine Rolle im Team; die Umschaltung „Mitglied/Verwaltung“ beim Anmelden entfällt.
Dazu gehören: Rate-Limits nach Konto statt nach `person_id`, und Aktionsfotos nur noch für angemeldete Mitglieder des Teams (heute schützt sie allein der zufällige Dateiname).
Vorhandene Admins mit eigenem und verknüpftem Mitgliedskonto werden zu einem Konto; beide bisherigen Passwörter gelten, bis ein neues gesetzt wird.
*Fertig, wenn:* bestehende Nutzer sich mit ihren bisherigen Daten anmelden können.

**3. Beitreten.** Registrierung ohne Schlüssel, Startseite ohne Team, Link `/beitreten/<code>`, Code eintippen, Einladung widerrufen. Das alte „Zugang anfragen“ ist schon entfernt; an seine Stelle tritt eine Beitrittsanfrage mit sichtbarem Status, damit entfällt der falsche Hinweis auf eine Nachricht.

So gebaut:
- Einladungen liegen vorerst weiter in der Datenbank des Teams (`invites`, Code im Klartext, damit Admins ihn erneut kopieren können). In Etappe 4 muss die Zuordnung Code → Team nach `accounts.db`. `join_requests` liegt schon dort.
- Je Einladung wählbar: sofort beitreten (Standard) oder erst nach Bestätigung. Heißt jemand wie ein vom Trainer angelegtes Profil ohne Konto, ist immer eine Bestätigung nötig; das Konto wird dann mit diesem Profil verbunden.
- Grenzen bis Etappe 4: Wer noch in keinem Team ist, kann „Passwort vergessen“ nicht nutzen (dafür braucht es einen Admin oder E-Mail). Entfernt ein Admin ein Mitglied, wird auch dessen Konto gelöscht.
*Fertig, wenn:* der Weg Link → Google → Team auf dem Handy durchläuft.

**4. Mehrere Teams.** Team gründen (mit Vorlagen-Auswahl), Umschalter, Team verlassen, Team löschen. Zwischenspeicher und Offline-Warteschlangen im Browser je Team trennen. Push nennt das Team und öffnet das richtige.

Dazu die **Mannschaftssatzung** (baut auf Strafenkatalog und Strafen auf):
- *Beiträge:* Betrag und Fälligkeit festlegen, je Mitglied „offen“ oder „bezahlt“, Übersicht, wer noch zahlen muss. Die App hält das nur fest, bezahlt wird außerhalb.
- *Strafen:* gibt es schon. Neu ist eine Vorlage, zum Beispiel zu spät, nicht abgesagt, keine Präsentationskleidung beim Spiel.
- *Rollen:* Mitgliedern Funktionen wie Trainer, Schatzmeister oder Jugendbetreuer geben. Eine Rolle kann das Kassenrecht bekommen: Strafen und Beiträge verwalten, ohne Admin zu sein.

So gebaut:
- Teams gründen darf zurzeit nur der Betreiber (Admin von Team 1); `TEAM_CREATION=everyone` öffnet es für alle.
- Einladungen bleiben in der Datenbank des Teams, der Server sucht den Code über alle Teams.
- Entfernt ein Admin ein Mitglied, bleibt dessen Konto bestehen.
- „Passwort vergessen“ beantwortet bei Konten in mehreren Teams nur der Betreiber. E-Mail-Versand fehlt weiterhin.
- Gelöschte Teams bleiben 30 Tage in `data/teams-deleted/`.

*Fertig, wenn:* offline gegebene Zusagen nach einem Teamwechsel im richtigen Team landen.

**5. Öffnen für andere.** Limits pro Team, Betreiber-Übersicht ohne Einblick in Inhalte, Schutz vor Massen-Registrierung, Datenschutztext und Vertrag zur Auftragsverarbeitung. Bezahlmodell erst danach.
*Vor Etappe 5 sollten keine fremden Vereine auf die Seite.*

## Worauf es ankommt

- **Datentrennung:** Test mit zwei Teams, die dieselben IDs verwenden, für jeden Bereich der API, dazu Bilder, Kalender-Abo, Gastlinks und Push.
- **Übernahme:** Skript mit Probelauf auf einer Kopie, Backup davor, Zählvergleich danach. Das bleibt überschaubar, solange live nur ein Admin-Eintrag existiert – ein Grund, jetzt umzubauen.
- **Doppelte Namen:** Anmeldenamen gelten künftig über alle Teams hinweg. Hat ein Admin ein eigenes und ein verknüpftes Mitgliedskonto, muss die Übernahme beide zu einem Konto zusammenführen.
- **Konten nie über E-Mail zusammenführen:** Google wird weiterhin nur über die Google-ID erkannt.
- **Alte Links:** Kalender-Abos, Gastlinks und `/register?code=` zeigen auf Team 1 und funktionieren weiter.
- **Konto löschen:** entfernt das Konto und anonymisiert die Profile in allen Teams. Der letzte Admin eines Teams muss vorher übergeben oder das Team löschen.
- **Passwort vergessen:** Heute hilft der Admin des Vereins. Bei einem Konto für mehrere Teams darf das kein einzelner Trainer mehr, sonst käme er in die anderen Teams. Dafür braucht es E-Mail-Versand oder Google, spätestens vor Etappe 4.

## Offene Fragen

1. **Wer darf Teams gründen?** Vorschlag: anfangs nur der Betreiber, ab Etappe 5 jeder. Beim Selbsthosten per Einstellung.
2. **Tritt man per Link sofort bei?** Vorschlag: ja, wie heute beim Einladungslink. Wahlweise mit Freigabe durch den Trainer.
