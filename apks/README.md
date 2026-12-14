# Android-Artefakte

Dieser Ordner ist die lokale Ablage fuer exportierte Android-Builds. Im Git-Repository bleibt absichtlich nur diese README versioniert.

## Erwartete Dateien

- `jt-orga-biometric-debug.apk` fuer lokale Tests
- `jt-orga-release-v*.apk` fuer lokal signierte Release-Tests
- `jt-orga-playstore-release-v*.aab` fuer Uploads in die Play Console
- `jt-orga-upload-certificate.pem` fuer Play App Signing

## Wichtige Regeln

- `*.apk`, `*.aab`, `*.idsig` und Keystores sind in `.gitignore`.
- Mitarbeitende sollen Binardateien nicht direkt im Git-Repository bearbeiten oder committen.
- Fuer gemeinsame Weitergabe werden GitHub Releases oder eine separate Dateiablage verwendet.

## Build-Pfade

Debug-APK:

```text
android-biometric/app/build/outputs/apk/debug/app-debug.apk
```

Release-AAB:

```text
android-biometric/app/build/outputs/bundle/release/app-release.aab
```

Optionale lokale Kopien koennen nach dem Build in diesen Ordner gelegt werden.
