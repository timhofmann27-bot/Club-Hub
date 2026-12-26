import React, { useRef, useState } from 'react';
import { accentColor, textColor } from '../lib/themeColors.ts';
import { ArrowLeft, Camera, CameraOff, CheckCircle, Clock, Loader2, QrCode, RotateCcw, ScanLine, XCircle } from 'lucide-react';
import confetti from 'canvas-confetti';
import Panel from '../components/ui/Panel';
import PageHeader from '../components/ui/PageHeader';
import Button, { ButtonLink } from '../components/ui/Button';
import { Input } from '../components/ui/Field';
import { useQrScanner } from '../hooks/useQrScanner.ts';
import { DEFAULT_TEAM_ID } from '../lib/teamSelection.ts';
import { parseCheckinPayload, type CheckinPayload } from '../lib/checkinQr.ts';
import { enqueueCheckin } from '../lib/offlineCheckin.ts';
import { cn } from '../lib/utils';

// Kleiner Audio-Feedback-Helfer (WebAudio, ohne Asset-Datei).
let audioCtx: AudioContext | null = null;
function beep(freq: number, durationMs: number, volume = 0.15) {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + durationMs / 1000);
  } catch {
    /* Audio nicht verfügbar — still ignorieren */
  }
}

function vibrate(pattern: number | number[]) {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern);
  } catch {
    /* nicht unterstützt */
  }
}

type CheckinStatus = 'idle' | 'success' | 'error' | 'queued';

export default function CheckinScanner() {
  const [scanResult, setScanResult] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<CheckinStatus>('idle');
  const [message, setMessage] = useState('');
  const inFlightRef = useRef(false);

  const scanner = useQrScanner({
    // Kamera ist beim Aufruf bereits gestoppt (siehe useQrScanner).
    onDetect: (text) => void performCheckin(text),
  });

  const triggerConfetti = () => {
    const end = Date.now() + 1.5 * 1000;
    const colors = [accentColor(), textColor()];

    (function frame() {
      confetti({
        particleCount: 5,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
        colors: colors
      });
      confetti({
        particleCount: 5,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
        colors: colors
      });

      if (Date.now() < end) {
        requestAnimationFrame(frame);
      }
    }());
  };

  const queueOffline = (payload: CheckinPayload) => {
    enqueueCheckin({
      eventId: payload.eventId,
      token: payload.token,
      queuedAt: new Date().toISOString(),
      team: payload.team ?? DEFAULT_TEAM_ID,
    });
    setStatus('queued');
    setMessage('Wird automatisch nachgemeldet, sobald wieder Internet da ist.');
    vibrate([30, 30, 30]);
    setScanResult('');
  };

  /**
   * Gemeinsamer Check-in-Pfad für Kamera-Scan UND manuelle Eingabe.
   */
  const performCheckin = async (raw: string) => {
    if (inFlightRef.current || !raw.trim()) return;
    inFlightRef.current = true;
    scanner.stop();

    setLoading(true);
    setStatus('idle');
    setMessage('');

    try {
      const payload = parseCheckinPayload(raw);

      // H2: Ohne Netz direkt in die Offline-Queue (wie /checkin/:eventId).
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        queueOffline(payload);
        return;
      }

      let res: Response;
      try {
        res = await fetch(`/api/public/events/${payload.eventId}/checkin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Team': payload.team ?? DEFAULT_TEAM_ID },
          body: JSON.stringify({ token: payload.token })
        });
      } catch {
        // Netzwerkfehler → Offline-Queue, später synchronisieren.
        queueOffline(payload);
        return;
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || 'Check-in fehlgeschlagen.');
      }

      setStatus('success');
      setMessage(data.eventTitle || 'Du bist eingecheckt.');
      vibrate([60, 40, 60]);
      beep(880, 120);
      setTimeout(() => beep(1174, 180), 130);
      triggerConfetti();
      setScanResult('');

    } catch (err: any) {
      setStatus('error');
      setMessage(err.message || 'Fehler beim Verarbeiten.');
      vibrate([200, 80, 200]);
      beep(220, 200);
      setTimeout(() => beep(174, 260), 210);
    } finally {
      setLoading(false);
      inFlightRef.current = false;
    }
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performCheckin(scanResult);
  };

  const scanNext = () => {
    setStatus('idle');
    setMessage('');
    void scanner.start();
  };

  const cameraLive = scanner.status === 'scanning';
  const cameraFailed =
    scanner.status === 'denied' ||
    scanner.status === 'unavailable' ||
    scanner.status === 'insecure' ||
    scanner.status === 'error';
  const hasResult = status !== 'idle';

  const statusText = loading
    ? 'Check-in wird verarbeitet …'
    : scanner.status === 'starting'
      ? 'Kamera wird gestartet …'
      : cameraLive
        ? 'Kamera aktiv – halte den QR-Code in den Rahmen.'
        : '';

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader
        eyebrow="Check-in"
        title="Vor Ort einchecken"
        subtitle="Scanne den QR-Code, den die Orga vor Ort zeigt – oder füge den Check-in-Link unten ein."
      />

      <Panel>
        {/* Sucher: Video bleibt gemountet (Ref für den Stream), wird nur ausgeblendet. */}
        <div
          className={cn(
            'relative aspect-square w-full overflow-hidden rounded-md border bg-surface',
            cameraLive ? 'border-border-strong' : 'border-border'
          )}
        >
          <video
            ref={scanner.videoRef}
            playsInline
            muted
            autoPlay
            aria-label="Kamera-Vorschau"
            className={cn(
              'absolute inset-0 h-full w-full object-cover transition-opacity duration-200',
              cameraLive ? 'opacity-100' : 'opacity-0'
            )}
          />

          {cameraLive && (
            <div className="pointer-events-none absolute inset-[14%]" aria-hidden="true">
              <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-sm border-l-4 border-t-4 border-accent" />
              <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-sm border-r-4 border-t-4 border-accent" />
              <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-sm border-b-4 border-l-4 border-accent" />
              <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-sm border-b-4 border-r-4 border-accent" />
            </div>
          )}

          {!cameraLive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
              {loading || scanner.status === 'starting' ? (
                <Loader2 className="h-8 w-8 shrink-0 animate-spin text-text-dim" aria-hidden="true" />
              ) : cameraFailed ? (
                <>
                  <CameraOff className="h-8 w-8 shrink-0 text-text-dim" aria-hidden="true" />
                  <p role="alert" className="max-w-[280px] text-sm font-semibold leading-relaxed text-text-muted">
                    {scanner.errorMessage}
                  </p>
                  {scanner.status !== 'insecure' && (
                    <Button variant="secondary" icon={RotateCcw} onClick={() => void scanner.start()}>
                      Erneut versuchen
                    </Button>
                  )}
                </>
              ) : hasResult ? (
                <Button size="lg" icon={ScanLine} onClick={scanNext}>
                  Nächsten Code scannen
                </Button>
              ) : (
                <>
                  <ScanLine className="h-8 w-8 shrink-0 text-text-dim" aria-hidden="true" />
                  <p className="max-w-[260px] text-sm text-text-dim">
                    Die Kamera wird nur für den Scan genutzt und danach sofort beendet.
                  </p>
                  <Button size="lg" icon={Camera} onClick={() => void scanner.start()}>
                    Kamera starten
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        <p role="status" aria-live="polite" className="mt-3 min-h-5 text-center text-sm font-medium text-text-dim">
          {statusText}
        </p>

        <div className="my-4 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span className="bc-label bc-label--plain">oder manuell</span>
          <span className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={handleScanSubmit} className="space-y-4">
          <Input
            id="checkin-link"
            label="Check-in-Link"
            icon={QrCode}
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={scanResult}
            onChange={(e) => setScanResult(e.target.value)}
            placeholder="https://…/checkin/1?token=…"
            required
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            icon={ScanLine}
            loading={loading}
            disabled={!scanResult.trim()}
          >
            {loading ? 'Wird geprüft …' : 'Check-in bestätigen'}
          </Button>
        </form>

        <div aria-live="polite">
          {status !== 'idle' && (
            <div
              role={status === 'error' ? 'alert' : 'status'}
              className={cn(
                'mt-4 flex items-start gap-3 border-t pt-4',
                status === 'success' && 'border-success/40',
                status === 'queued' && 'border-warning/40',
                status === 'error' && 'border-danger/40'
              )}
            >
              {status === 'success' && <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />}
              {status === 'queued' && <Clock className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />}
              {status === 'error' && <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />}
              <div className="min-w-0">
                <p
                  className={cn(
                    'font-display text-[1.0625rem] font-bold',
                    status === 'success' && 'text-success',
                    status === 'queued' && 'text-warning',
                    status === 'error' && 'text-danger'
                  )}
                >
                  {status === 'success' && 'Eingecheckt!'}
                  {status === 'queued' && 'Offline gespeichert'}
                  {status === 'error' && 'Check-in fehlgeschlagen'}
                </p>
                <p className="mt-0.5 text-sm text-text-muted">{message}</p>
              </div>
            </div>
          )}
        </div>
      </Panel>

      <div className="mt-4 flex justify-center">
        <ButtonLink to="/" variant="ghost" size="sm" icon={ArrowLeft}>
          Zurück zu den Aktionen
        </ButtonLink>
      </div>
    </div>
  );
}
