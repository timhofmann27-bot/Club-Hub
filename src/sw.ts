/**
 * Club-Hub Service Worker — combines Workbox precaching with a custom
 * `push` event handler.
 *
 * Why a custom SW? The previous Workbox-generated SW handled precaching
 * and OSM tile caching, but did NOT register a `push` listener — so even
 * when a user had Notification.permission='granted' and a valid
 * pushSubscription on the server, incoming push messages from FCM/Mozilla
 * were silently dropped. This SW restores that path.
 *
 * Why injectManifest instead of importScripts?
 * - injectManifest lets Workbox inject its precache manifest into our
 *   file at build time, so we get the type-safe `self.__WB_MANIFEST`
 *   injection. Manual importScripts has no compile-time check and is
 *   brittle.
 */

/// <reference lib="webworker" />

import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

declare const self: ServiceWorkerGlobalScope;

// --- Workbox precaching ---
// `self.__WB_MANIFEST` is replaced at build time with the list of static
// assets the app ships with. Anything listed here will be cached on
// install and served cache-first.
precacheAndRoute(self.__WB_MANIFEST || []);
cleanupOutdatedCaches();

// --- Workbox runtime caching (preserved from previous SW) ---
// OpenStreetMap tile lookups are cached for 30 days. Without this the
// map component re-fetches every tile on every page load.
registerRoute(
  /^https:\/\/nominatim\.openstreetmap\.org\/.*/i,
  new CacheFirst({
    cacheName: 'osm-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 50,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
  'GET',
);

// --- Runtime API-Caching (Offline-Lesen) ---
// GET-Anfragen an die öffentlichen Mitglieder-/Kalender-/Pinnwand-Endpunkte
// werden network-first gecacht: online immer frisch, offline der letzte
// bekannte Stand. Damit sind Kalender, Pinnwand, Shop & Profil auch ohne
// Netz lesbar. POST/PUT/DELETE sind bewusst NICHT gecacht (nur GET).
//
// Sicherheit: logout() löscht sämtliche Caches und den Service Worker, damit
// auf einem geteilten Gerät keine personenbezogenen Daten des Vorgängers
// liegen bleiben.
registerRoute(
  ({ request, url }) =>
    request.method === 'GET' &&
    /^\/api\/(public|calendar|board)\//.test(url.pathname) &&
    !url.pathname.startsWith('/api/public/guest-link'),
  new NetworkFirst({
    cacheName: 'api-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      {
        // Jedes Team bekommt seinen eigenen Cache-Eintrag; Team 1 behält die
        // nackte URL (Kompatibilität mit vorhandenen Offline-Ständen).
        cacheKeyWillBeUsed: async ({ request }: { request: Request }) => {
          const team = request.headers.get('X-Team');
          if (!team || team === '1') return request;
          const url = new URL(request.url);
          url.searchParams.set('__team', team);
          return url.toString();
        },
      },
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24 * 7,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// --- JS-Chunks: erst beim ersten Besuch aus dem Netz, danach cache-first ---
// Vermeidet den ~10-MB-Precache aller JS-Chunks beim Erstbesuch und hält
// React.lazy Code-Splitting wirksam. Wiederholte (auch offline-)Besuche laden
// die Chunks aus dem Cache.
registerRoute(
  ({ url }) => /\/assets\/.*\.js$/.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: 'js-chunks-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
  'GET',
);

// --- Push event handler ---
// Browser fires this when a push message arrives from FCM/Mozilla.
// Payload shape: { title, body, url?, icon?, tag?, actions?, token? }
// `actions` werden als Notification-Buttons gerendert (Android/iOS), `token`
// erlaubt dem notificationclick-Handler eine RSVP-Antwort ohne App-Öffnung.
self.addEventListener('push', (event: PushEvent) => {
  let data: any = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: 'Club-Hub', body: event.data.text() };
    }
  }

  const title = typeof data.title === 'string' ? data.title : 'Club-Hub';
  const body = typeof data.body === 'string' ? data.body : '';
  const url = typeof data.url === 'string' ? data.url : '/';
  const icon = typeof data.icon === 'string' ? data.icon : '/icon-192.png';
  const tag = typeof data.tag === 'string' ? data.tag : undefined;
  const token = typeof data.token === 'string' ? data.token : undefined;
  const team = typeof data.team === 'string' || typeof data.team === 'number' ? String(data.team) : undefined;
  const actions = Array.isArray(data.actions)
    ? data.actions
        .filter((a: any) => a && typeof a.action === 'string' && typeof a.title === 'string')
        .slice(0, 2)
        .map((a: any) => ({ action: a.action, title: a.title }))
    : undefined;

  event.waitUntil(
    (async () => {
      // Note: this handler never runs inside the Android APK. Android
      // WebView does not implement the Push API (`PushManager` is
      // undefined), so no subscription exists there and no push is ever
      // delivered to this worker. The native window.ClubHub bridge can only
      // display notifications the page itself triggers — it is not a
      // delivery channel. Reaching APK users requires FCM in the wrapper.
      const win = await (self as any).clients.matchAll({ type: 'window', includeUncontrolled: true });

      const options: NotificationOptions = {
        body,
        icon,
        badge: '/icon-192.png',
        data: { url, token, team },
        tag,
        requireInteraction: false,
        // Notification-Actions (max. 2 — Android Chrome zeigt die ersten zwei)
        ...(actions && actions.length > 0 ? { actions } : {}),
        // vibrate is widely supported on Android (where most pushes land)
        ...(typeof Notification !== 'undefined' &&
          (Notification as any).vibrate && { vibrate: [200, 100, 200] }),
      };

      try {
        await self.registration.showNotification(title, options);
      } catch (err) {
        // Notification API unavailable or denied — surface to dev console.
        console.error('[sw] showNotification failed:', err);
      }

      // Hint the open app that a push arrived so it can refresh its
      // notification badge without re-fetching everything.
      win.forEach((c: Client) => c.postMessage({ type: 'jt-push-received', payload: data }));
    })(),
  );
});

// RSVP-Action-Mapping: erlaubte Notification-Actions → Status.
// Whitelist statt freier Strings, damit der Klick-Handler nichts Beliebiges tut.
// Nur die Zusage wird direkt gespeichert. „Absage" braucht einen Grund
// (Server-Regel) und öffnet deshalb die Aktion mit ?absage=1 — dort fragt
// die App den Grund ab.
const RSVP_ACTIONS: Record<string, 'yes'> = {
  'rsvp-yes': 'yes',
};

/** Hängt ?absage=1 an eine gleich-origin Ziel-URL. */
function withDeclineFlag(url: string): string {
  try {
    const u = new URL(url, self.location.origin);
    if (u.origin !== self.location.origin) return url;
    u.searchParams.set('absage', '1');
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return url;
  }
}

// --- Notification click handler ---
// Tippt der User auf „Zusage", wird die Antwort direkt über den Invite-Token
// gespeichert — ohne die App zu öffnen. „Absagen …" öffnet die Aktion mit
// Grund-Abfrage (siehe RSVP_ACTIONS).
// Ein normaler Klick (action === '') öffnet wie bisher die Ziel-URL.
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  const action = event.action || '';
  const baseUrl: string =
    (event.notification.data && event.notification.data.url) || '/';
  const targetUrl: string = action === 'rsvp-no' ? withDeclineFlag(baseUrl) : baseUrl;
  const status = RSVP_ACTIONS[action];
  const token = event.notification.data && event.notification.data.token;
  const team = event.notification.data && event.notification.data.team;

  if (status && typeof token === 'string') {
    event.waitUntil(
      (async () => {
        let saved = false;
        let errorMsg = 'Antwort konnte nicht gespeichert werden.';
        try {
          const res = await fetch(`/api/public/invite/${encodeURIComponent(token)}/respond`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(team ? { 'X-Team': String(team) } : {}) },
            body: JSON.stringify({ status }),
          });
          if (res.ok) {
            saved = true;
          } else {
            const err = await res.json().catch(() => ({}));
            if (typeof err?.error === 'string') errorMsg = err.error;
          }
        } catch {
          // Offline — Fehler-Bestätigung unten reicht.
        }

        await self.registration.showNotification(
          saved ? 'Zugesagt ✓' : 'Antwort nicht gespeichert',
          {
            body: saved
              ? 'Deine Rückmeldung wurde gespeichert.'
              : errorMsg,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            data: { url: baseUrl },
          }
        );

        // Offene Fenster auffrischen (Dashboard/Event-Ansicht) — die Antwort
        // ist jetzt auf dem Server, lokale Status müssen nachgezogen werden.
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        wins.forEach((c: Client) => c.postMessage({ type: 'jt-push-received', payload: { rsvpAnswered: status } }));
      })(),
    );
    return;
  }

  // Normaler Klick: URL öffnen, vorhandenen Tab fokussieren oder neuen öffnen.
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const sameOrigin = allClients.find((c) => new URL(c.url).origin === self.location.origin);
      if (sameOrigin && 'focus' in sameOrigin) {
        await sameOrigin.focus();
        // Navigate the focused tab to the target URL if different.
        if (!sameOrigin.url.endsWith(targetUrl)) {
          sameOrigin.navigate(targetUrl).catch(() => {
            sameOrigin.postMessage({ type: 'jt-navigate', url: targetUrl });
          });
        }
        return;
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});

// --- Take over new SW immediately so updates don't sit waiting ---
// Combined with `registerType: 'autoUpdate'` in vite-plugin-pwa this
// means users see new versions on their next page load without manual
// refresh dance.
self.addEventListener('install', () => {
  (self as any).skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((self as any).clients.claim());
});