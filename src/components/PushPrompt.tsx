import React, { useState, useEffect } from 'react';
import Button from './ui/Button';
import { Bell, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import toast from 'react-hot-toast';

export default function PushPrompt() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Check if push is supported and not denied
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (cancelled || existing) return;
        // Prompt auch bei 'granted' zeigen, solange keine Subscription
        // existiert — ein fehlgeschlagener/zurückgesetzter Stand kann so
        // jederzeit repariert werden, statt sich dauerhaft zu verstecken.
        if (Notification.permission === 'default' || Notification.permission === 'granted') {
          timer = setTimeout(() => { if (!cancelled) setShow(true); }, 3000);
        }
      } catch (e) {
        console.error('Push state check failed:', e);
      }
    })();

    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, []);

  const handleSubscribe = async () => {
    setShow(false);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return;

      const registration = await navigator.serviceWorker.ready;

      // Backend uses cookie-based auth (vereinsrunde_admin_token / vereinsrunde_person_token). The
      // fetch must include credentials so the cookies are sent — a Bearer
      // header is silently ignored by requirePersonAuth and would 401.
      const res = await fetch('/api/push/vapid-public-key', {
        credentials: 'include',
      });
      if (!res.ok) {
        // Most likely not logged in (no vereinsrunde_person_token cookie). Surface that.
        toast.error('Bitte zuerst einloggen, dann Benachrichtigungen aktivieren.');
        return;
      }
      const { publicKey } = await res.json();

      const convertedVapidKey = urlBase64ToUint8Array(publicKey);

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey,
      });

      const subRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription),
      });
      if (!subRes.ok) {
        const errText = await subRes.text();
        console.error('Push subscribe failed', subRes.status, errText);
        toast.error(`Server-Fehler beim Aktivieren (${subRes.status}).`);
        return;
      }

      toast.success('Benachrichtigungen aktiviert!');
    } catch (error) {
      console.error('Push subscription failed:', error);
      // Echten Fehler sichtbar machen — ohne Kontext bleibt „Fehler bei der
      // Aktivierung" nicht diagnostizierbar (z.B. VAPID, SW-Registration).
      const detail = error instanceof Error && error.name
        ? `${error.name}${error.message ? `: ${error.message}` : ''}`
        : 'Unbekannter Fehler';
      toast.error(`Fehler bei der Aktivierung (${detail.slice(0, 140)})`);
    }
  };

  // Sitzt oben unter der Kopfzeile — so kollidiert er nie mit dem
  // Installationshinweis und dem Dock unten.
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          role="dialog"
          aria-labelledby="push-prompt-title"
          className="bc-panel bc-panel--raised bc-accent-bar fixed inset-x-3 top-[calc(var(--app-header-h)+0.75rem)] z-[55] p-4 shadow-overlay md:inset-x-auto md:right-6 md:w-96"
        >
          <button
            onClick={() => setShow(false)}
            aria-label="Hinweis schließen"
            className="absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-surface hover:text-text"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex items-start gap-3 pr-10">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-accent/12 text-accent">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 id="push-prompt-title" className="font-display text-lg font-bold leading-tight text-text">Bleib auf dem Laufenden</h3>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">Sofort Bescheid wissen, wenn eine neue Aktion oder Abstimmung startet.</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button onClick={handleSubscribe} icon={Bell}>Aktivieren</Button>
            <Button variant="secondary" onClick={() => setShow(false)}>Später</Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
