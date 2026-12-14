import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle, XCircle, Loader2, Home, Clock } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import StatusCard from '../components/ui/StatusCard';
import { ButtonLink } from '../components/ui/Button';
import { typesetTitle } from '../lib/utils';
import { haptics } from '../lib/haptics';
import { submitCheckin } from '../lib/offlineCheckin';
import { flushPendingCheckins } from '../lib/offlineCheckinSync';

export default function Checkin() {
  const { eventId } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [status, setStatus] = useState<'loading' | 'success' | 'error' | 'queued'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [eventTitle, setEventTitle] = useState('');

  // H2: Offene Offline-Check-ins beim Öffnen der Seite nachsynchronisieren.
  useEffect(() => {
    void flushPendingCheckins();
  }, []);

  useEffect(() => {
    if (!eventId || !token) {
      haptics.error();
      setStatus('error');
      setErrorMsg('Ungültiger Check-in Link. Der Token oder die Aktions-ID fehlt.');
      return;
    }

    const performCheckin = async () => {
      const result = await submitCheckin(Number(eventId), token);
      if (result.ok === true) {
        haptics.success();
        setEventTitle(result.eventTitle);
        setStatus('success');
      } else if ('queued' in result) {
        // H2: nur echte Verbindungsfehler landen in der Offline-Queue.
        haptics.warning();
        setStatus('queued');
      } else {
        haptics.error();
        setErrorMsg(result.error);
        setStatus('error');
      }
    };

    // Kurzer Frame-Delay, damit der Loading-Zustand kurz sichtbar ist,
    // ohne dass man an der Tür 1,5s wartet.
    const timer = setTimeout(performCheckin, 400);
    return () => clearTimeout(timer);
  }, [eventId, token]);

  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-surface p-4 text-text selection:bg-accent/25 sm:p-6">
      <div className="w-full max-w-[420px]">
        <AnimatePresence mode="wait">
          {status === 'loading' && (
            <StatusCard
              key="loading"
              tone="neutral"
              icon={Loader2}
              spin
              eyebrow="Check-in"
              title="Wird geprüft …"
            >
              <p className="text-[0.9375rem] leading-relaxed text-text-muted">
                Dein Check-in-Code wird geprüft. Einen Moment …
              </p>
            </StatusCard>
          )}

          {status === 'success' && (
            <StatusCard key="success" tone="success" icon={CheckCircle} eyebrow="Check-in erfolgreich" title="Eingecheckt!">
              <div className="border-y border-border py-3">
                <p className="font-display text-micro font-bold uppercase tracking-[0.12em] text-text-dim">Aktion</p>
                <p className="mt-1 font-display text-[1.0625rem] font-bold leading-snug text-text">{typesetTitle(eventTitle)}</p>
              </div>
              <p className="text-sm leading-relaxed text-text-muted">
                Deine Anwesenheit ist registriert, dein Status steht automatisch auf „Dabei“.
              </p>
              <ButtonLink to="/" variant="primary" size="lg" block icon={Home}>
                Zum Dashboard
              </ButtonLink>
            </StatusCard>
          )}

          {/* H2 — offline, wird später synchronisiert */}
          {status === 'queued' && (
            <StatusCard key="queued" tone="warning" icon={Clock} eyebrow="Offline-Check-in gespeichert" title="Wird synchronisiert">
              <p className="text-[0.9375rem] leading-relaxed text-text">
                Dein Check-in ist auf diesem Gerät zwischengespeichert. Sobald du wieder Internet hast, wird er automatisch nachgemeldet.
              </p>
              <p className="text-sm leading-relaxed text-text-muted">
                Du musst nichts weiter tun – dein Status wird dann auf „Dabei“ gesetzt.
              </p>
              <ButtonLink to="/" variant="secondary" size="lg" block icon={Home}>
                Zum Dashboard
              </ButtonLink>
            </StatusCard>
          )}

          {status === 'error' && (
            <StatusCard key="error" tone="danger" icon={XCircle} eyebrow="Check-in" title="Fehlgeschlagen">
              <p role="alert" className="text-[0.9375rem] font-semibold leading-relaxed text-danger">
                {errorMsg}
              </p>
              <p className="text-sm leading-relaxed text-text-muted">
                Bitte lass den QR-Code von der Orga neu öffnen und scanne ihn noch einmal – oder lass dich manuell auf der Anwesenheitsliste abhaken.
              </p>
              <ButtonLink to="/" variant="secondary" size="lg" block icon={Home}>
                Zum Dashboard
              </ButtonLink>
            </StatusCard>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}
