import { ArrowLeft, Shield, Lock, Fingerprint, RefreshCw, Eye } from 'lucide-react';
import Panel from '../components/ui/Panel';
import PageHeader from '../components/ui/PageHeader';
import { ButtonLink } from '../components/ui/Button';

export default function Privacy() {
  return (
    <main className="ember-ambient min-h-dvh px-[var(--page-gutter)] pb-12 pt-safe text-text selection:bg-accent selection:text-accent-foreground">
      <div className="mx-auto max-w-3xl pt-3">
        <ButtonLink to="/login" variant="ghost" icon={ArrowLeft} className="-ml-2 mb-3">
          Zurück zum Login
        </ButtonLink>

        <PageHeader
          eyebrow="Rechtliches"
          title={<>Datenschutz&shy;erklärung</>}
          subtitle="Informationen über die Verarbeitung Ihrer Daten gemäß DSGVO"
        />

        <div className="space-y-4 leading-relaxed">
          
          {/* Section 1 */}
          <Panel padding="lg">
            <h2 className="mb-3 flex items-start gap-3 font-display text-xl font-bold leading-snug text-text">
              <Shield className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <span>1. Einleitung & Verantwortlicher</span>
            </h2>
            <div>
                <p className="text-[0.9375rem] text-text-muted mb-3">
                  Diese Datenschutzerklärung klärt Sie über die Art, den Umfang und Zweck der Verarbeitung von personenbezogenen Daten 
                  innerhalb der <strong>Club-Hub App</strong> auf. Der Schutz Ihrer Daten hat für uns höchste Priorität.
                </p>
                <p className="text-sm text-text-dim">
                  <strong>Verantwortlicher:</strong> Der Betreiber und Administrator dieses Club-Hub Systems. Da dieses System als geschlossene, private Instanz betrieben wird, wenden Sie sich bei Auskunfts- oder Löschanfragen bitte direkt an den Administrator Ihres jeweiligen Vereins, Ihrer Gruppe oder Ihres Systems.
                </p>
              </div>
          </Panel>

          {/* Section 2 */}
          <Panel padding="lg">
            <h2 className="mb-3 flex items-start gap-3 font-display text-xl font-bold leading-snug text-text">
              <Lock className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <span>2. Welche Daten wir verarbeiten</span>
            </h2>
            <div>
                <p className="text-[0.9375rem] text-text-muted mb-4">
                  Wir verarbeiten personenbezogene Daten unserer Nutzer grundsätzlich nur, soweit dies zur Bereitstellung einer funktionsfähigen Applikation sowie unserer Inhalte und Leistungen erforderlich ist.
                </p>
                
                <div className="divide-y divide-border border-t border-border">
                  <div className="py-3 last:pb-0">
                    <h3 className="bc-label bc-label--plain mb-1.5">Profildaten</h3>
                    <p className="text-sm text-text-dim">
                      Name, E-Mail-Adresse, Passwort (verschlüsselt via bcryptjs) und optional Ihr Profilbild. Diese Daten dienen der Identifikation im System und der Darstellung Ihres Mitgliederprofils.
                    </p>
                  </div>
                  <div className="py-3 last:pb-0">
                    <h3 className="bc-label bc-label--plain mb-1.5">Eventdaten & Beiträge</h3>
                    <p className="text-sm text-text-dim">
                      Zusagen, Absagen, Vielleicht-Meldungen zu Aktionen, erstellte Beiträge und Kommentare an der Pinnwand, Einträge in Mitbringlisten, abgegebene Stimmen bei Umfragen sowie Chat-Nachrichten in Events.
                    </p>
                  </div>
                  <div className="py-3 last:pb-0">
                    <h3 className="bc-label bc-label--plain mb-1.5">Server-Logfiles</h3>
                    <p className="text-sm text-text-dim">
                      IP-Adresse, Datum/Uhrzeit des Abrufs, aufgerufene Route, Browsertyp/Betriebssystem und übertragene Datenmenge. Diese Daten werden zur Systemsicherheit und Abwehr von Angriffen (z.B. Brute-Force-Sperren) verarbeitet.
                    </p>
                  </div>
                  <div className="py-3 last:pb-0">
                    <h3 className="bc-label bc-label--plain mb-1.5">Gaming & Shop</h3>
                    <p className="text-sm text-text-dim">
                      Gesammelte virtuelle Münzen (Coins), erworbene Shop-Artikel, Login-Streaks sowie freigeschaltete Erfolge. Diese dienen der Motivation und Gamification innerhalb der geschlossenen Gruppe.
                    </p>
                  </div>
                </div>
              </div>
          </Panel>

          {/* Section 3 */}
          <Panel padding="lg">
            <h2 className="mb-3 flex items-start gap-3 font-display text-xl font-bold leading-snug text-text">
              <Fingerprint className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <span>3. Biometrische Daten (Android App & Passkeys)</span>
            </h2>
            <div>
                <p className="text-[0.9375rem] text-text-muted mb-3">
                  Die Club-Hub App unterstützt moderne, kennwortlose Logins mittels WebAuthn (Passkeys) im Browser.
                </p>
                <div className="mt-3 rounded-md border border-warning/45 bg-warning/[0.08] p-4 text-sm leading-relaxed text-text">
                  <strong>Wichtig:</strong> Zu keinem Zeitpunkt werden biometrische Rohdaten (wie Ihr Fingerabdruck oder Ihr Gesichtsmuster) an unsere Server gesendet, dort gespeichert oder verarbeitet. Die biometrische Verifikation erfolgt vollständig lokal und hardwareverschlüsselt durch das Betriebssystem Ihres Gerätes (Android BiometricPrompt). Unsere App erhält lediglich eine kryptografische Bestätigung über die erfolgreiche Authentifizierung.
                </div>
              </div>
          </Panel>

          {/* Section 4 */}
          <Panel padding="lg">
            <h2 className="mb-3 flex items-start gap-3 font-display text-xl font-bold leading-snug text-text">
              <RefreshCw className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <span>4. Cookies, Offline-Speicher & Push-Meldungen</span>
            </h2>
            <div>
                
                <h3 className="bc-label bc-label--plain mb-1.5 mt-4">Sicherheitscookies (JWT)</h3>
                <p className="text-[0.9375rem] text-text-muted mb-3">
                  Wir nutzen technisch notwendige Cookies, um Ihre Sitzung aufrechtzuerhalten. Das Authentifizierungs-Token (JWT) wird als verschlüsseltes, nicht per JavaScript auslesbares Cookie (HttpOnly, Secure, SameSite) übertragen.
                </p>

                <h3 className="bc-label bc-label--plain mb-1.5 mt-4">Offline-Daten & PWA</h3>
                <p className="text-[0.9375rem] text-text-muted mb-3">
                  Um die Funktionsfähigkeit im Offline-Modus zu ermöglichen, speichert die Anwendung statische Assets und Eventdaten lokal auf Ihrem Gerät (IndexedDB, LocalStorage, Cache Storage). Sie können diese Daten jederzeit über die Einstellungen Ihres Browsers löschen.
                </p>

                <h3 className="bc-label bc-label--plain mb-1.5 mt-4">Firebase & Push-Mitteilungen</h3>
                <p className="text-[0.9375rem] text-text-muted">
                  Für den Versand von wichtigen Benachrichtigungen (z.B. neue Events, dringende Nachrichten) verwenden wir Web-Push bzw. Firebase Cloud Messaging. Hierfür wird ein anonymisierter Geräte-Token (Push-Token) auf unseren Servern gespeichert. Dieser Token wird ausschließlich zum Zweck der Nachrichtenübermittlung genutzt und verfällt bzw. wird gelöscht, wenn Sie Benachrichtigungen in den App-Einstellungen oder Systemeinstellungen deaktivieren.
                </p>
              </div>
          </Panel>

          {/* Section 5 */}
          <Panel padding="lg">
            <h2 className="mb-3 flex items-start gap-3 font-display text-xl font-bold leading-snug text-text">
              <Eye className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <span>5. Google Sign-In & Drittanbieter-Integrationen</span>
            </h2>
            <div>
                
                <h3 className="bc-label bc-label--plain mb-1.5">Google Login</h3>
                <p className="text-[0.9375rem] text-text-muted mb-3">
                  Wenn Sie sich über die Google-Schaltfläche anmelden, leiten wir Sie zu Google weiter. Nach Ihrer Zustimmung übermittelt Google uns Ihre Google-Kontokennung, Ihren Namen, Ihre E-Mail-Adresse und Ihr Profilbild; dauerhaft speichern wir davon nur die Kontokennung und die E-Mail-Adresse. Die Google-Anmeldung ist freiwillig, vor dem Klick werden keine Daten an Google übertragen. Es findet kein Tracking Ihres App-Verhaltens durch Google über unsere Infrastruktur statt.
                </p>

                <h3 className="bc-label bc-label--plain mb-1.5 mt-4">Wetterdaten & Karten</h3>
                <p className="text-[0.9375rem] text-text-muted">
                  Für die Anzeige von Wetterdaten und Standorten auf Karten laden wir Daten von Open-Meteo und OpenStreetMap. Dabei wird Ihre IP-Adresse an diese Dienste übertragen, um den Standort für die Karte oder das Wetter anzuzeigen. Es werden jedoch keine personenbezogenen Identifikatoren wie Ihr Name oder Benutzername an diese Server gesendet.
                </p>
              </div>
          </Panel>

          {/* Section 6 */}
          <Panel padding="lg">
            <h2 className="mb-3 flex items-start gap-3 font-display text-xl font-bold leading-snug text-text">
              <Shield className="mt-1 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
              <span>6. Ihre Rechte gemäß DSGVO</span>
            </h2>
            <div>
                <p className="text-[0.9375rem] text-text-muted mb-3">
                  Als betroffene Person haben Sie folgende gesetzliche Rechte gegenüber dem Verantwortlichen:
                </p>
                <ul className="list-disc pl-5 space-y-2 text-[0.9375rem] text-text-muted">
                  <li><strong>Auskunftsrecht (Art. 15 DSGVO):</strong> Sie können Auskunft darüber verlangen, ob und welche personenbezogenen Daten wir über Sie speichern.</li>
                  <li><strong>Berichtigungsrecht (Art. 16 DSGVO):</strong> Sie können die sofortige Berichtigung unrichtiger oder Vervollständigung unvollständiger Daten verlangen.</li>
                  <li><strong>Löschungsrecht (Art. 17 DSGVO):</strong> Sie haben das Recht, die Löschung Ihrer Daten zu verlangen (z.B. bei Austritt aus der Organisation).</li>
                  <li><strong>Einschränkung der Verarbeitung (Art. 18 DSGVO):</strong> Sie können die Einschränkung der Verarbeitung verlangen, falls die Richtigkeit der Daten bestritten wird.</li>
                  <li><strong>Datenübertragbarkeit (Art. 20 DSGVO):</strong> Sie können verlangen, Ihre Daten in einem strukturierten, gängigen Format zu erhalten.</li>
                  <li><strong>Widerspruchsrecht (Art. 21 DSGVO):</strong> Sie können jederzeit gegen die zukünftige Verarbeitung Ihrer Daten widersprechen.</li>
                </ul>
              </div>
          </Panel>

          <ButtonLink to="/konto-loeschen" variant="secondary">Konto löschen</ButtonLink>

          <p className="mt-8 text-center text-xs text-text-dim">
            Stand dieser Datenschutzerklärung: {new Date().toLocaleDateString('de-DE')}
          </p>
        </div>
      </div>
    </main>
  );
}
