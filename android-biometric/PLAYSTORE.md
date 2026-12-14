# Vereinsrunde in Google Play

## Store-Eintrag auf Deutsch

**App-Name**
Vereinsrunde

**Kurzbeschreibung**
Termine, Rückmeldungen und die Pinnwand für deinen Verein an einem Ort.

**Beschreibung**
Vereinsrunde hilft Sportteams, Vereinen und festen Gruppen bei der gemeinsamen Organisation. Mitglieder sehen geplante Termine, sagen zu oder ab und finden Neuigkeiten sowie Umfragen auf der Pinnwand.

- Kalender mit Wochen- und Monatsansicht
- Zu- und Absagen zu Einladungen
- Neuigkeiten, Umfragen und Austausch auf der Pinnwand
- Gruppen- und Mitgliederverwaltung für die Vereinsleitung

Für die Anmeldung brauchst du einen Zugang zu deiner Vereinsrunde-Instanz. Wenn dein Verein Vereinsrunde bereits nutzt, frag eure Vereinsleitung nach einem Zugang.

## Veröffentlichung

1. Einen dauerhaft erreichbaren HTTPS-Server mit eigener Vereinsrunde-Datenbank und den Produktionsschlüsseln betreiben. Web-App, Registrierung, Anmeldung, Kontolöschung und Backups auf der Zielinstanz prüfen. Ein lokaler Entwicklungsserver und die private Cloud-Vorschau sind für die Veröffentlichung ungeeignet.
2. Die öffentlich erreichbaren URLs für Datenschutz (`/datenschutz`) und Kontolöschung (`/konto-loeschen`) unter der produktiven Domain festlegen. Verantwortliche Organisation, Kontakt, Speicherfristen und tatsächlich eingesetzte Dienste im Datenschutztext ergänzen. Das Play-Formular zur Datensicherheit anhand der konkreten Produktionskonfiguration ausfüllen.
3. Im verifizierten Play-Console-Konto eine App mit der Paketkennung `app.vereinsrunde.mobile` vorbereiten, Play App Signing konfigurieren und das signierte Bundle zunächst beim internen Test hochladen. Für die App-Prüfung ein separates Testkonto mit nachvollziehbaren Anmeldeschritten in der Play Console hinterlegen. Hierfür keine echten Mitgliederdaten übernehmen.
4. Den Android-Build auf Geräten prüfen: erster Start, Anmeldung, Gerätesperre, Kalender, Pinnwand, QR-Kamera samt verweigerter Berechtigung und Kontolöschung. Aufnahmen vom tatsächlichen Android-Build erstellen und im passenden Geräteformat hochladen. Die vorbereiteten Dateien [App-Icon](../apks/store-assets/vereinsrunde/app_icon.png) und [Feature-Grafik](../apks/store-assets/vereinsrunde/feature_graphic.png) gehören zur neuen App.
5. Die in der Play Console angezeigten Test- und Freigabeanforderungen erfüllen. Bei betroffenen neuen persönlichen Entwicklerkonten erfordert Google vor dem Antrag auf Produktionszugang einen geschlossenen Test mit mindestens zwölf Testern, die mindestens 14 Tage durchgehend teilnehmen. Anschließend die Produktionsversion zur Prüfung einreichen.

[Google Play – Testanforderungen für neue persönliche Entwicklerkonten](https://support.google.com/googleplay/android-developer/answer/14151465)
[Google Play – Anforderungen an die Kontolöschung](https://support.google.com/googleplay/android-developer/answer/13327111)
