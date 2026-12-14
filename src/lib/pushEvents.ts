import { useEffect, useRef } from 'react';

export const PUSH_RECEIVED_EVENT = 'jt-push-received';
export const NAVIGATE_EVENT = 'jt-navigate';

/**
 * Hört auf Nachrichten des Service Workers (Push erhalten / Navigations-
 * Wunsch) und reicht sie als window-CustomEvents weiter. Damit können
 * beliebige Komponenten (Dashboard, Pinnwand, Benachrichtigungen) sofort
 * reagieren, wenn im offenen Fenster ein Push ankommt — statt auf das
 * nächste Polling-Intervall zu warten.
 */
export function useServiceWorkerMessages(onNavigate?: (url: string) => void) {
  const navRef = useRef(onNavigate);
  navRef.current = onNavigate;

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'jt-push-received') {
        window.dispatchEvent(new CustomEvent(PUSH_RECEIVED_EVENT, { detail: data.payload }));
      } else if (data.type === 'jt-navigate' && typeof data.url === 'string') {
        window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { url: data.url } }));
        navRef.current?.(data.url);
      }
    };

    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, []);
}

/**
 * Führt `refresh` aus, sobald im offenen Fenster ein Push ankommt
 * (reagiert auf das window-Event aus useServiceWorkerMessages).
 */
export function usePushRefresh(refresh: () => void) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const handler = () => refreshRef.current();
    window.addEventListener(PUSH_RECEIVED_EVENT, handler);
    return () => window.removeEventListener(PUSH_RECEIVED_EVENT, handler);
  }, []);
}
