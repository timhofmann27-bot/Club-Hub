# Vereinsrunde für Android

Die Android-App öffnet eine Vereinsrunde-Instanz über HTTPS. Sie bietet eine lokale Gerätesperre per Biometrie oder Geräte-PIN und einen QR-Check-in mit Kamerazugriff. Die Web-App benötigt weiterhin eine Anmeldung. Außerhalb der konfigurierten Instanz öffnet die App HTTPS-Links im Systembrowser.

- Paket für Google Play: `app.vereinsrunde.mobile`
- Paket für Debug-Installationen: `app.vereinsrunde.mobile.debug`
- Android 9 oder neuer, kompiliert für Android API 36

## Debug-Build

Android Studio mit JDK 17 oder 21 und Android SDK Platform 36 sowie Build Tools 36.0.0 installieren. Aus diesem Verzeichnis bauen:

```sh
./gradlew :app:assembleDebug :app:lintDebug
```

Der lokale Debug-Build zeigt ohne Serverkonfiguration einen Hinweis. Für einen Ende-zu-Ende-Test `VEREINSRUNDE_WEB_ORIGIN` auf die erreichbare HTTPS-Instanz setzen. Die Adresse muss ohne Zusatzpfad angegeben werden. Der Debug-Build landet unter `app/build/outputs/apk/debug/app-debug.apk`.

## Signiertes Android App Bundle

Für Play App Signing einen eigenen Upload-Schlüssel für Vereinsrunde verwenden. Die lokale Datei `android-biometric/keystore.properties` wird von Git ignoriert. In dieser Datei die vier Felder `storeFile`, `storePassword`, `keyAlias` und `keyPassword` hinterlegen. `storeFile` kann relativ zum Android-Projekt oder absolut sein. Upload-Schlüssel und Passwörter außerhalb des Repositorys verwahren.

Mit produktiver `VEREINSRUNDE_WEB_ORIGIN` und der lokalen Signierkonfiguration:

```sh
./gradlew :app:bundleRelease
```

Das signierte Bundle liegt unter `app/build/outputs/bundle/release/app-release.aab`. Bei Folgeversionen den `versionCode` erhöhen. Die Schritte für den Eintrag und die Freigabe stehen in [PLAYSTORE.md](PLAYSTORE.md).

Web Push wird im Android-WebView nicht unterstützt. Google-Anmeldung, Passkeys im WebView und Hintergrundbenachrichtigungen gehören erst nach jeweils erfolgreicher Geräteprüfung in die Store-Beschreibung.
