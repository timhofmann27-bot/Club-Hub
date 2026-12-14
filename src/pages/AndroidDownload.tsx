import { useEffect, useState } from 'react';
import { ArrowLeft, Download, Github, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import { ButtonLink, buttonClasses } from '../components/ui/Button';
import { BrandMark } from '../components/AuthShell';
import { ANDROID_APK_URL, ANDROID_RELEASE, ANDROID_RELEASES_URL, formatBytes, formatReleaseDate } from '../lib/androidRelease';

/**
 * Öffentliche Download-Seite für die Android-App (kein Login nötig, Route
 * außerhalb des AdminLayout). Ziel: APK in zwei Schritten aufs Handy –
 * Knopf fürs Handy, QR-Code für den Umweg über den Rechner.
 */
export default function AndroidDownload() {
  const [qrCode, setQrCode] = useState<string | null>(null);

  // QR-Code erst im Browser erzeugen: hält `qrcode` aus dem Start-Bundle.
  useEffect(() => {
    let active = true;
    import('qrcode')
      .then((mod) => mod.default.toDataURL(ANDROID_APK_URL, {
        margin: 1,
        width: 512,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#ffffff' },
      }))
      .then((url) => { if (active) setQrCode(url); })
      .catch(() => { /* QR ist Beiwerk – ohne ihn bleibt der Download-Knopf. */ });
    return () => { active = false; };
  }, []);

  const release = ANDROID_RELEASE;

  return (
    <main className="ember-ambient min-h-dvh px-[var(--page-gutter)] pb-12 pt-safe text-text selection:bg-accent selection:text-accent-foreground">
      <div className="mx-auto max-w-3xl pt-3">
        <div className="mb-5">
          <BrandMark />
          <ButtonLink to="/login" variant="ghost" icon={ArrowLeft} size="sm" className="-ml-2 mt-3">
            Zurück zum Login
          </ButtonLink>
        </div>

        <PageHeader
          eyebrow="Android"
          title="Vereinsrunde fürs Handy"
          subtitle="Direkt als APK installieren – ohne Play Store und ohne Wartezeit auf Test-Freigaben."
        />

        <div className="space-y-4">
          <Panel padding="lg" tone="accent" bar="accent" label="Aktuelle Version">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <p className="font-display text-2xl font-bold leading-tight text-text">
                Version {release.version}
              </p>
              <p className="text-sm text-text-muted">{formatReleaseDate(release.releasedOn)}</p>
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-muted">
              <li>{formatBytes(release.sizeBytes)}</li>
              <li>Android {release.minAndroid} oder neuer</li>
              <li className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-4 text-success" aria-hidden="true" />
                signiert
              </li>
            </ul>

            <a
              href={ANDROID_APK_URL}
              className={buttonClasses({ size: 'lg', block: true, className: 'mt-5' })}
              rel="noopener noreferrer"
            >
              <Download className="size-5" aria-hidden="true" />
              APK herunterladen
            </a>
            <p className="mt-2 text-center text-micro text-text-dim">
              Lädt {formatBytes(release.sizeBytes)} direkt von GitHub
            </p>
          </Panel>

          <div className="grid gap-4 sm:grid-cols-2">
            <Panel padding="lg" label="Installation" bar="accent">
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold text-text">
                <Smartphone className="size-5 text-accent" aria-hidden="true" />
                In drei Schritten
              </h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-text-muted">
                <li>APK herunterladen und in der Benachrichtigung oder unter „Downloads“ antippen.</li>
                <li>
                  Android fragt nach der Erlaubnis für diese Quelle – bestätigen und
                  „Installieren“ wählen. Warnt Play Protect, „Trotzdem installieren“ antippen:
                  Die App liegt nicht im Play Store.
                </li>
                <li>App öffnen und mit deinem Vereinsrunde-Zugang anmelden.</li>
              </ol>
            </Panel>

            <Panel padding="lg" label="Vom Rechner">
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold text-text">
                <QrCode className="size-5 text-accent" aria-hidden="true" />
                Code scannen
              </h2>
              {qrCode ? (
                <img
                  src={qrCode}
                  alt="QR-Code zum Download der Vereinsrunde-APK"
                  width={512}
                  height={512}
                  className="mx-auto aspect-square w-full max-w-48 rounded-md bg-white p-2"
                />
              ) : (
                <p className="text-sm text-text-muted">QR-Code wird geladen …</p>
              )}
              <p className="mt-3 text-center text-sm text-text-muted">
                Mit der Handy-Kamera scannen – der Download startet direkt.
              </p>
            </Panel>
          </div>

          <Panel padding="lg" label="Updates">
            <p className="text-sm leading-relaxed text-text-muted">
              Eine neue Version installierst du genauso: APK erneut herunterladen und über die
              vorhandene Installation legen. Deine Anmeldung und Einstellungen bleiben erhalten,
              solange die App mit demselben Schlüssel signiert ist.
            </p>
            <a
              href={ANDROID_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: 'secondary', block: true, className: 'mt-4' })}
            >
              <Github className="size-4" aria-hidden="true" />
              Alle Versionen auf GitHub
            </a>
          </Panel>

          <details className="bc-panel p-4 text-sm text-text-muted">
            <summary className="cursor-pointer select-none font-semibold text-text">
              Prüfsumme der Datei
            </summary>
            <p className="mt-3 text-text-muted">
              Nach dem Download vergleichbar mit <code className="text-micro">sha256sum Vereinsrunde.apk</code>:
            </p>
            <p className="mt-2 break-all font-mono text-micro text-text-dim">{release.sha256}</p>
            <p className="mt-2 text-micro text-text-dim">versionCode {release.versionCode}</p>
          </details>

          <p className="text-center text-micro text-text-dim">
            Web-App ohne Installation: einfach diese Seite im Browser öffnen und anmelden.
          </p>
        </div>
      </div>
    </main>
  );
}
