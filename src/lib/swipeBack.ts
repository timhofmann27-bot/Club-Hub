import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * iOS-artige Zurück-Geste (Mobile-Plan 2.3): Wisch vom linken Bildschirmrand
 * nach rechts → `navigate(-1)` — wie natives Zurück-Wischen in iOS-Apps.
 *
 * Regeln, damit nichts kaputtgeht:
 * - Start nur in den ersten 28px am linken Rand (kein Konflikt mit Karten,
 *   Swipe-Karten oder horizontal scrollbaren Listen in der Bildschirmmitte)
 * - Nur wenn die Geste dominant horizontal ist (dx > |dy| · 1.5)
 * - Auslösen bei genug Distanz ODER schnellem Flick
 * - Nur wenn es im Verlauf etwas zurück gibt (history.state.idx > 0)
 */
export function useSwipeBack(): void {
  const navigate = useNavigate();
  const startRef = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    const EDGE = 28;
    const MIN_DISTANCE = 80;
    const MIN_FLICK_DISTANCE = 45;
    const MIN_VELOCITY = 0.5; // px/ms

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (t.clientX > EDGE) {
        startRef.current = null;
        return;
      }
      startRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
    };

    const onTouchEnd = (e: TouchEvent) => {
      const start = startRef.current;
      startRef.current = null;
      if (!start) return;
      const t = e.changedTouches[0];
      if (!t) return;

      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const dt = Math.max(Date.now() - start.t, 1);
      const velocity = dx / dt;

      const horizontal = dx > Math.abs(dy) * 1.5;
      const farEnough = dx > MIN_DISTANCE;
      const fastFlick = dx > MIN_FLICK_DISTANCE && velocity > MIN_VELOCITY;
      const canGoBack = (window.history.state as { idx?: number } | null)?.idx !== undefined
        ? (window.history.state as { idx?: number }).idx! > 0
        : false;

      if (horizontal && (farEnough || fastFlick) && canGoBack) {
        navigate(-1);
      }
    };

    const onTouchCancel = () => {
      startRef.current = null;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [navigate]);
}
