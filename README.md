# Vereinsrunde

Vereinsrunde ist eine Web-App für Sportteams, Vereine und andere feste Gruppen. Mitglieder sehen ihre Termine, sagen zu oder ab und tauschen sich an der Pinnwand aus. Die Verwaltung organisiert Termine, Einladungen und Mitglieder.

## Lokale Entwicklung

Voraussetzung ist Node.js 24. Installiere die Abhängigkeiten mit `npm ci`. Lege für diese Instanz eine eigene `.env.local` an. Verwende dazu `.env.example` als Vorlage, ersetze die Platzhalter durch eigene Werte und lass optionale Integrationen leer, wenn du sie nicht verwendest. Mit `openssl rand -hex 32` kannst du pro Geheimnis einen eigenen Zufallswert erzeugen. Das Repository erwartet ein VAPID-Schlüsselpaar beim Start. Erzeuge es lokal mit `./node_modules/.bin/web-push generate-vapid-keys` und übernimm beide Werte in die lokale Datei.

Starte die App mit `PORT=3001 npm run dev`. Express und Vite laufen zusammen. SQLite initialisiert `data/data.db` beim ersten Start. Der initiale Adminname steht in `ADMIN_USERNAME`, das Startpasswort in `ADMIN_PASSWORD`.

```sh
npm run typecheck
npm run build
TMPDIR=/tmp node --env-file=.env.local --run test
```

Der Web-Start prüft die Datenbank über `GET /api/health/ready`.

## Umfang

Der Web- und PWA-Auftritt ist für Vereinsrunde gestaltet. Shop und Strafenkatalog sind aus der Hauptnavigation ausgeblendet. Die bisherigen Module und API-Endpunkte sind weiterhin im Quellcode vorhanden.

Die Android-App hat eine eigene Paketkennung und lädt eine explizit konfigurierte Vereinsrunde-Instanz. Für den Play-Store-Release sind eine produktive HTTPS-Adresse und ein eigener Upload-Schlüssel nötig. [Android-Build](android-biometric/README.md) · [Play-Store-Eintrag und Freigabe](android-biometric/PLAYSTORE.md)

## Web-Backend für Android

Für eine Produktionsinstanz muss der Host öffentlich per HTTPS erreichbar sein. Eine eigene Produktions-Env-Datei mit den Einstellungen aus `.env.example` und ein eigenes, dauerhaft gesichertes SQLite-Datenverzeichnis verwenden. Dann auf dem Zielserver die absoluten Pfade setzen und den Dienst starten:

```sh
export VEREINSRUNDE_ENV_FILE=/srv/vereinsrunde/production.env
export VEREINSRUNDE_DATA_DIR=/srv/vereinsrunde/data
docker compose up -d --build vereinsrunde-app
```

Die Beispielpfade müssen auf dem Zielserver vorhanden sein. Docker bindet den Dienst lokal an Port 3001. Das mitgelieferte `Caddyfile` verbindet ihn mit der Domain aus `VEREINSRUNDE_DOMAIN`. DNS und die HTTPS-Erreichbarkeit müssen auf das Zielsystem zeigen. Falls der lokale Port angepasst wird, muss `VEREINSRUNDE_HTTP_PORT` sowohl für Compose als auch für Caddy denselben Wert haben.

## Betrieb

Die laufende Instanz auf dem Strato-Server (`ch.hofmannsys.de`) steht in
[docs/DEPLOY.md](docs/DEPLOY.md): Pfade, Caddy-Block, Update-Skript, Backups
und der Ablauf für neue APK-Releases.

## Lizenz

Der Projektcode steht unter der [MIT-Lizenz](LICENSE). Mitgelieferte Drittkomponenten behalten ihre eigenen Lizenzbedingungen.

- Archivo und Inter stehen unter der SIL Open Font License 1.1. Die Hinweise liegen unter [public/fonts](public/fonts).
- Der Gradle Wrapper enthält seinen Lizenzhinweis in der JAR-Datei. Abhängigkeiten aus npm und Maven stehen unter den Lizenzen ihrer jeweiligen Projekte.
