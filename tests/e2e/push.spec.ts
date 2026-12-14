import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { openTestDb } from './helpers/e2eDb.ts';

/**
 * Push-Flow (Browser) — testet den deterministisch testbaren Teil:
 *  - Admin-Login setzt den vereinsrunde_admin_token-Cookie (requirePersonAuth fällt auf
 *    Admin-Token zurück, Subscription landet auf der Admin-Person)
 *  - VAPID-Public-Key wird geladen, PushPrompt erscheint
 *  - „Aktivieren" → pushManager.subscribe wird aufgerufen → der App-Code
 *    sendet die Subscription an POST /api/push/subscribe → 201 + DB-Eintrag
 *  - Service-Worker-Nachrichten lösen stillen Refresh / Navigation aus
 *
 * Headless-Chromium kann den echten Push-Service (FCM/Mozilla) nicht
 * erreichen — pushManager.subscribe schlägt dort immer mit
 * "permission denied" fehl. Deshalb wird subscribe im Browser-Kontext
 * gestubbt (Fake-Subscription). Der komplette App-Flow darüber (VAPID-Fetch,
 * POST /api/push/subscribe, SW-Nachrichten) läuft real durch.
 *
 * Aufräumen: Die Test-Subscription wird am Ende aus der DB entfernt.
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

test.describe('Push-Flow', () => {
  test('PushPrompt → Subscription → SW-Nachrichten', async ({ page, context }) => {
    // Headless-Chromium setzt Notification.permission standardmäßig auf
    // 'denied'. Der PushPrompt erscheint aber nur bei 'default'. Damit der
    // Prompt sichtbar wird, reportet ein init-script 'default' — während die
    // ECHTE Permission per grantPermissions auf 'granted' steht, damit
    // requestPermission() durchläuft. pushManager.subscribe wird gestubbt,
    // weil der echte Push-Service im Headless-Test nicht erreichbar ist.
    await context.addInitScript(() => {
      try {
        Object.defineProperty(Notification, 'permission', {
          get: () => 'default',
          configurable: true,
        });
      } catch {}
      // Fake-Subscription für den Push-Service (im Headless nicht erreichbar).
      const fakeSubscription = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/playwright-e2e-test-endpoint',
        getKey: (name: 'p256dh' | 'auth') => {
          if (name === 'p256dh') return new Uint8Array(65).fill(1);
          return new Uint8Array(16).fill(2);
        },
        toJSON: () => ({
          endpoint: 'https://fcm.googleapis.com/fcm/send/playwright-e2e-test-endpoint',
          keys: {
            p256dh: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
            auth: 'CCCCCCCCCCCCCCCCCCCCCCCC',
          },
        }),
        unsubscribe: async () => true,
      } as unknown as PushSubscription;
      try {
        const origSubscribe = PushManager.prototype.subscribe;
        PushManager.prototype.subscribe = async function (...args: any[]) {
          void origSubscribe; // Real-Aufruf bewusst nicht — Push-Service fehlt.
          return fakeSubscription;
        };
      } catch {}
    });
    await context.grantPermissions(['notifications'], { origin: 'http://localhost:3001' });

    // --- 1. Admin-Login (Passwort nur aus .env.local, wird nie ausgegeben) ---
    const loginRes = await context.request.post('/api/auth/login', {
      data: {
        username: process.env.ADMIN_USERNAME || 'admin',
        password: loadEnvValue('ADMIN_PASSWORD'),
      },
    });
    expect(loginRes.status()).toBe(200);
    const loginBody = await loginRes.json();
    expect(loginBody.role).toBe('admin');

    // --- 2. Dashboard laden, PushPrompt sollte erscheinen ---
    await page.goto('/');
    await expect(page.locator('text=Bleib auf dem Laufenden')).toBeVisible({ timeout: 15000 });

    // --- 3. VAPID-Key-Endpunkt liefert einen Key (mit Cookie) ---
    const vapidRes = await context.request.get('/api/push/vapid-public-key');
    expect(vapidRes.status()).toBe(200);
    const { publicKey } = await vapidRes.json();
    expect(typeof publicKey).toBe('string');
    expect(publicKey.length).toBeGreaterThan(20);

    // --- 4. „Aktivieren" → Subscription wird an den Server gesendet ---
    let subscribeStatus = 0;
    let subscribeBody: any = null;
    page.on('response', async (res) => {
      if (res.url().includes('/api/push/subscribe')) {
        subscribeStatus = res.status();
        subscribeBody = await res.json().catch(() => null);
      }
    });

    await page.locator('button', { hasText: 'Aktivieren' }).click();

    await expect
      .poll(async () => subscribeStatus, { timeout: 15000 })
      .toBe(201);
    expect(subscribeBody?.success).toBe(true);

    // --- 5. SW-Nachricht jt-push-received → Seite lädt still nach ---
    // Als Admin wird auf "/" das Admin-Dashboard gerendert (kein
    // usePushRefresh-Handler). Die Pinnwand nutzt usePushRefresh ebenfalls
    // und lädt bei einem Push still /api/board/posts nach.
    await page.goto('/pinnwand');
    await expect(page).toHaveURL(/\/pinnwand$/);
    await page.waitForTimeout(1500); // Pinnwand initial laden lassen

    let boardFetch = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/board/posts')) boardFetch++;
    });

    // SW→Seite-Nachricht simulieren, wie sie der SW bei einem echten Push
    // an die Seite schickt (clients.postMessage). controller.postMessage
    // ginge in die falsche Richtung (Seite→SW).
    await page.evaluate(() => {
      navigator.serviceWorker.dispatchEvent(new MessageEvent('message', {
        data: { type: 'jt-push-received', payload: { title: 'Test-Push', body: 'Stiller Refresh' } },
      }));
    });

    await expect.poll(async () => boardFetch, { timeout: 10000 }).toBeGreaterThan(0);

    // --- 6. SW-Nachricht jt-navigate → Router navigiert ---
    await page.evaluate(() => {
      navigator.serviceWorker.dispatchEvent(new MessageEvent('message', {
        data: { type: 'jt-navigate', url: '/kalender' },
      }));
    });
    await page.waitForURL(/\/kalender$/, { timeout: 10000 });

    // --- 7. Aufräumen: Test-Subscription aus der DB entfernen ---
    const endpoint = 'https://fcm.googleapis.com/fcm/send/playwright-e2e-test-endpoint';
    const db = await openTestDb();
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
    db.close();
  });
});
