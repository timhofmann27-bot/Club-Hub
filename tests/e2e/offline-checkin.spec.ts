import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import crypto from 'crypto';
import path from 'path';
import { openTestDb } from './helpers/e2eDb.ts';

/**
 * Offline-Checkin (H2) — kompletter Roundtrip:
 *   1. Checkin-API wird abgebrochen (simuliert Offline) → „Offline-Check-in
 *      gespeichert“ + Eintrag in der localStorage-Queue
 *   2. Netz wieder da (online-Event) → Queue wird synchronisiert
 *   3. Server: Invitee ist eingecheckt (checked_in = 1)
 *
 * Token wird wie in adminRouter.checkin-qr gebaut (HMAC über eventId:timestamp).
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

test.describe('Offline-Checkin (H2)', () => {
  let eventId = 0;

  test.beforeAll(async () => {
    const db = await openTestDb();
    const ev = db.prepare(
      `INSERT INTO events (title, description, date, location, type)
       VALUES (?, ?, ?, ?, 'event')`
    ).run('E2E-Offline-Checkin', 'wird nach dem Test gelöscht', '2099-01-01T10:00:00', 'Testort');
    eventId = Number(ev.lastInsertRowid);
    db.close();
  });

  test.afterAll(async () => {
    const db = await openTestDb();
    db.prepare('DELETE FROM invitees WHERE event_id = ?').run(eventId);
    db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    db.close();
  });

  test('Offline → Queue → online → Server eingecheckt', async ({ page, context }) => {
    await context.request.get('/api/health'); // CSRF-Cookie
    const login = await context.request.post('/api/auth/login', {
      data: { username: process.env.ADMIN_USERNAME || 'admin', password: loadEnvValue('ADMIN_PASSWORD') },
    });
    expect(login.status()).toBe(200);

    // Gültiger Checkin-Token (HMAC wie der Admin-QR-Endpunkt).
    const timestamp = Date.now();
    const hmac = crypto.createHmac('sha256', loadEnvValue('JWT_SECRET'))
      .update(`${eventId}:${timestamp}`).digest('hex');
    const token = Buffer.from(JSON.stringify({ eventId, timestamp, hmac })).toString('base64url');

    // Checkin-API abbrechen → simuliert Offline für genau diesen Aufruf.
    await page.route('**/api/public/events/*/checkin', (route) => route.abort('internetdisconnected'));

    await page.goto(`/checkin/${eventId}?token=${encodeURIComponent(token)}`);
    await expect(page.locator('text=Offline-Check-in gespeichert')).toBeVisible({ timeout: 20000 });

    // Queue-Eintrag vorhanden
    const queue = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('club-hub-checkin-queue-v1') || '[]')
    );
    expect(queue.length).toBe(1);
    expect(queue[0].eventId).toBe(eventId);

    // Netz wieder da: Route freigeben + online-Event auslösen → Sync läuft.
    await page.unroute('**/api/public/events/*/checkin');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect
      .poll(
        async () =>
          page.evaluate(() => JSON.parse(localStorage.getItem('club-hub-checkin-queue-v1') || '[]').length),
        { timeout: 10000 }
      )
      .toBe(0);

    // Server: der eingeloggte Nutzer ist jetzt eingecheckt.
    const db = await openTestDb();
    const checkedIn = db.prepare(
      'SELECT COUNT(*) as count FROM invitees WHERE event_id = ? AND checked_in = 1'
    ).get(eventId) as { count: number };
    expect(checkedIn.count).toBeGreaterThanOrEqual(1);
    db.close();
  });
});
