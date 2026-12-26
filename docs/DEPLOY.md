# Deploy auf ch.hofmannsys.de

Produktionsinstanz dieser App läuft auf dem Strato-Server (`ssh strato`,
`/opt/vereinsrunde`). Der Web-Auftritt und die APK-Auslieferung liegen unter
derselben Domain; die Android-App lädt genau diese Adresse
(`VEREINSRUNDE_WEB_ORIGIN=https://ch.hofmannsys.de`).

## Aufbau

| Baustein | Wert |
|---|---|
| Verzeichnis | `/opt/vereinsrunde` (Git-Clone von `Club-Hub`, Branch `master`) |
| Container | `vereinsrunde-app`, Port `127.0.0.1:3001` → Container `3000` |
| Daten | `/opt/vereinsrunde/data` (bind mount, SQLite inkl. WAL) |
| Backups | `/opt/vereinsrunde/backups` → im Container `/app/backups` |
| Env | `/opt/vereinsrunde/production.env` (chmod 600, nicht im Git) |
| Reverse Proxy | Caddy-Container `caddy-proxy`, Site-Block `ch.hofmannsys.de` in `/etc/caddy/Caddyfile` |

`docker-compose.override.yml` liegt nur auf dem Server (nicht im Repo), weil
sie Server-Eigenheiten abbildet: festes Subnetz `10.213.7.0/24` (das
Standard-Adresspool des Docker-Daemons ist erschöpft), Backup-Mount und
Log-Rotation (`json-file`, 10 MB × 3).

## Erstinstallation (erledigt am 14.12.2026)

1. `mkdir -p /opt/vereinsrunde && git clone https://github.com/timhofmann27-bot/Club-Hub.git .`
2. `production.env` mit `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `JWT_SECRET`
   (64 Hex), `DB_ENCRYPTION_KEY` (64 Hex), `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PORT=3000`, `NODE_ENV=production`.
   VAPID-Paar aus dem gebauten Image erzeugen:
   `docker run --rm --entrypoint node vereinsrunde-vereinsrunde-app --input-type=module -e 'import wp from "web-push"; console.log(wp.generateVAPIDKeys())'`
3. `.env` für die Compose-Interpolation:
   `VEREINSRUNDE_ENV_FILE=/opt/vereinsrunde/production.env`,
   `VEREINSRUNDE_DATA_DIR=/opt/vereinsrunde/data`,
   `VEREINSRUNDE_HTTP_PORT=3001`.
4. Caddy-Block anhängen (Sicherheits-Header setzt die Express-App selbst —
   CSP, Permissions-Policy, X-Frame-Options — deshalb hier keine Duplikate):

   ```caddyfile
   ch.hofmannsys.de {
       log
       encode zstd gzip
       reverse_proxy 127.0.0.1:3001
   }
   ```

5. `docker exec caddy-proxy caddy validate --config /etc/caddy/Caddyfile`,
   dann `docker restart caddy-proxy`. **Wichtig:** Die Caddy-Instanz läuft mit
   `admin off`, ein `caddy reload` ist deshalb nicht möglich; ein Neustart
   unterbricht alle Sites für wenige Sekunden.

### Google-Anmeldung einschalten (optional)

1. In der [Google Cloud Console](https://console.cloud.google.com/auth/clients) einen
   OAuth-Client vom Typ „Webanwendung“ anlegen. Autorisierte Weiterleitungs-URI:
   `https://ch.hofmannsys.de/api/public/auth/google/callback`. Die App unter
   „Zielgruppe“ veröffentlichen, sonst dürfen nur eingetragene Testnutzer rein.
2. `GOOGLE_CLIENT_ID` und `GOOGLE_CLIENT_SECRET` in `production.env` eintragen.
3. `docker compose up -d` in `/opt/vereinsrunde`. Ohne beide Werte bleibt der
   Google-Knopf ausgeblendet.

### Wer Teams gründen darf (optional)

Ohne Einstellung dürfen das nur Admins des ersten Teams. `TEAM_CREATION=everyone` in
`production.env` erlaubt es jedem Konto. Das sollte erst an, wenn Limits und
Datenschutztext stehen (`docs/PLAN_TEAMS.md`, Etappe 5).

Zugangsdaten liegen ausschließlich in `production.env`:
`ssh strato grep -E '^ADMIN_(USERNAME|PASSWORD)=' /opt/vereinsrunde/production.env`

## Updates

```sh
ssh strato /opt/vereinsrunde/deploy.sh
```

Das Skript macht `git pull --ff-only` auf `master`, zieht ein
SQLite-Online-Backup, baut das Image, startet den Container neu und prüft
`http://127.0.0.1:3001/api/health` (30 × 2 s). Schlägt der Healthcheck fehl,
zeigt es die letzten Logzeilen und endet mit Exit-Code 1.

Nur Code-Änderungen ohne neuen Build (z. B. Docs) brauchen kein Deploy.

## Backups

Cron (root): täglich 03:20 UTC, `scripts/backup-db.js` im Container, Retention
10 Dateien im Skript. Log: `/var/log/vereinsrunde-backup.log`.
Gesichert werden die Konten (`accounts-<zeit>.db`) und alle Teams, Datenbank und Bilder (`files-<zeit>/`); weitere
Teams liegen unter `backups/teams/<id>/`. Bilder zurückspielen: `photos/` und
`merch/` aus `files-<zeit>/` nach `data/` kopieren.
Restore: Container stoppen, `data/data.db` durch die gewählte Datei aus
`backups/` ersetzen (WAL-Dateien `-wal`/`-shm` löschen), Container starten.
`data/accounts.db` immer mit dem Stand derselben Uhrzeit ersetzen: Konten und
Mitglieder gehören zusammen.

Zurück auf eine Version vor den gemeinsamen Konten: Die alte Version läuft mit
denselben Daten weiter, `accounts.db` ignoriert sie. Passwörter, die in dieser
Zeit geändert werden, kennt die neue Version danach nicht.

## Android-APK veröffentlichen

1. `android-biometric/app/build.gradle`: `versionCode`/`versionName` erhöhen.
2. Bauen (JDK 21, nicht 27):
   `JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ANDROID_HOME=$HOME/Android/Sdk VEREINSRUNDE_WEB_ORIGIN=https://ch.hofmannsys.de ./gradlew :app:assembleRelease`
3. Release auf GitHub anlegen und die Datei **exakt als `Club-Hub.apk`**
   anhängen — nur so bleibt
   `https://github.com/timhofmann27-bot/Club-Hub/releases/latest/download/Club-Hub.apk`
   gültig.
4. `src/lib/androidRelease.ts` (Version, Datum, `sizeBytes`, `sha256`) und
   `tests/androidRelease.test.ts`-Lauf aktualisieren, committen, deployen.
   Ohne Schritt 4 zeigt `/download` alte Zahlen.

## Smoke-Test nach Deploy

```sh
for p in / /login /download /register /api/health /api/health/ready; do
  printf '%-22s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "https://ch.hofmannsys.de$p"
done
curl -sIL https://github.com/timhofmann27-bot/Club-Hub/releases/latest/download/Club-Hub.apk | head -1
```

Danach am Handy: `/download` öffnen, APK installieren, mit dem Admin- oder
einem Testkonto anmelden.
