import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'fs';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import QRCode from 'qrcode';
import { openTestDb } from './helpers/e2eDb.ts';

/**
 * Admin-QR-Scanner (/checkin) — Live-Kamera-Scan:
 *   1. Chromium bekommt eine Fake-Kamera (.y4m), die einen QR-Code in den
 *      Server-Farben zeigt (helle Module auf dunklem Grund = invertierter
 *      Kontrast wie /api/public/checkin-qr). Linux-Chromium hat kein
 *      BarcodeDetector → hier läuft der jsQR-Fallback (wie iOS Safari).
 *      Admin tippt „Kamera starten“ → Check-in erfolgreich, Kamera aus,
 *      Invitee in der DB eingecheckt.
 *   2. getUserMedia wird verweigert → deutsche Meldung, manuelles Feld bleibt.
 *
 * Kodiert wird der persönliche Einladungslink (/checkin/:id?token=<invite>),
 * damit der Test unabhängig davon ist, ob der Admin mit einer Person verknüpft ist.
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

const FAKE_CAMERA_ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

/** BT.601-Luma (Studio-Range) einer RGB-Farbe. */
function luma([r, g, b]: [number, number, number]): number {
  return Math.round(16 + (65.481 * r + 128.553 * g + 24.966 * b) / 255);
}

/**
 * Schreibt ein Y4M-Video (1 Frame, Chromium spielt es in Schleife) mit dem
 * QR-Code mittig auf dunklem App-Hintergrund. Graustufen (U/V = 128) — für
 * die Erkennung zählt nur die Helligkeit.
 */
function writeQrY4m(file: string, text: string) {
  const W = 640;
  const H = 480;
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const margin = 2; // wie der Server-QR
  const scale = Math.floor((H - 60) / (size + margin * 2));
  const qrPx = (size + margin * 2) * scale;
  const ox = Math.floor((W - qrPx) / 2);
  const oy = Math.floor((H - qrPx) / 2);

  const moduleY = luma([0xef, 0x44, 0x44]); // rot  (#ef4444)
  const lightY = luma([0x07, 0x07, 0x08]); // „hell“ = fast schwarz (#070708)
  const surfaceY = luma([0x14, 0x13, 0x10]); // App-Oberfläche

  const yPlane = Buffer.alloc(W * H, surfaceY);
  for (let y = 0; y < qrPx; y++) {
    for (let x = 0; x < qrPx; x++) {
      const col = Math.floor(x / scale) - margin;
      const row = Math.floor(y / scale) - margin;
      const isModule = col >= 0 && row >= 0 && col < size && row < size && qr.modules.get(row, col);
      yPlane[(oy + y) * W + (ox + x)] = isModule ? moduleY : lightY;
    }
  }
  const chroma = Buffer.alloc((W / 2) * (H / 2), 128);

  writeFileSync(
    file,
    Buffer.concat([
      Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`),
      Buffer.from('FRAME\n'),
      yPlane,
      chroma,
      chroma,
    ])
  );
}

async function loginAsAdmin(request: import('@playwright/test').APIRequestContext) {
  await request.get('/api/health'); // CSRF-Cookie
  const login = await request.post('/api/auth/login', {
    data: { username: process.env.ADMIN_USERNAME || 'admin', password: loadEnvValue('ADMIN_PASSWORD') },
  });
  expect(login.status()).toBe(200);
}

test.describe('Check-in-Scanner (Live-Kamera)', () => {
  let eventId = 0;
  let personId = 0;
  const inviteToken = crypto.randomBytes(32).toString('hex');
  const eventTitle = `E2E-QR-Scanner-${Date.now()}`;
  let tmpDir = '';

  test.beforeAll(async () => {
    const db = await openTestDb();
    eventId = Number(
      db.prepare(
        `INSERT INTO events (title, description, date, location, type)
         VALUES (?, ?, ?, ?, 'event')`
      ).run(eventTitle, 'wird nach dem Test gelöscht', '2099-01-01T10:00:00', 'Testort').lastInsertRowid
    );
    personId = Number(
      db.prepare('INSERT INTO persons (name) VALUES (?)').run('E2E Scanner-Person').lastInsertRowid
    );
    db.prepare(
      `INSERT INTO invitees (event_id, person_id, name_snapshot, token, status)
       VALUES (?, ?, ?, ?, 'pending')`
    ).run(eventId, personId, 'E2E Scanner-Person', inviteToken);
    db.close();
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'jt-qr-'));
  });

  test.afterAll(async () => {
    const db = await openTestDb();
    db.prepare('DELETE FROM invitees WHERE event_id = ?').run(eventId);
    db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    db.prepare("DELETE FROM notifications WHERE user_type = 'person' AND user_id = ?").run(personId);
    db.prepare('DELETE FROM persons WHERE id = ?').run(personId);
    db.close();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  test('Kamera-Scan → Check-in erfolgreich, Kamera aus, DB eingecheckt', async ({
    browserName,
    playwright,
    launchOptions,
    baseURL,
  }) => {
    test.skip(browserName !== 'chromium', 'Fake-Kamera-Flags gibt es nur in Chromium');

    const videoFile = path.join(tmpDir, 'checkin-qr.y4m');
    writeQrY4m(videoFile, `${baseURL}/checkin/${eventId}?token=${inviteToken}`);

    // Eigener Browser-Start: die konfigurierten launchOptions bleiben erhalten,
    // nur die Fake-Kamera-Flags kommen dazu.
    const browser = await playwright.chromium.launch({
      ...launchOptions,
      args: [...(launchOptions.args ?? []), ...FAKE_CAMERA_ARGS, `--use-file-for-fake-video-capture=${videoFile}`],
    });
    try {
      const context = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await loginAsAdmin(context.request);
      const page = await context.newPage();

      await page.goto('/checkin');
      await expect(page.getByRole('heading', { name: 'Vor Ort einchecken' })).toBeVisible();
      // --use-fake-ui-for-media-stream meldet die Berechtigung als „granted“ →
      // die Kamera startet automatisch. Ohne Autostart (z. B. iOS) tippt der
      // Admin „Kamera starten“. Beide Pfade müssen zum Check-in führen.
      const success = page.getByText('Eingecheckt!');
      const startButton = page.getByRole('button', { name: 'Kamera starten' });
      await expect(success.or(startButton)).toBeVisible({ timeout: 10_000 });
      if (await startButton.isVisible()) await startButton.click();

      await expect(success).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(eventTitle)).toBeVisible();

      // Kamera nach dem Treffer gestoppt, „Nächsten Code scannen“ angeboten.
      await expect(page.getByRole('button', { name: 'Nächsten Code scannen' })).toBeVisible();
      expect(
        await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).srcObject)
      ).toBeNull();

      const db = await openTestDb();
      const row = db
        .prepare('SELECT checked_in FROM invitees WHERE event_id = ? AND person_id = ?')
        .get(eventId, personId) as { checked_in: number } | undefined;
      db.close();
      expect(row?.checked_in).toBe(1);

      await context.close();
    } finally {
      await browser.close();
    }
  });

  test('Kamerazugriff verweigert → klare Meldung, manuelles Feld bleibt', async ({ page, context }) => {
    await page.addInitScript(() => {
      if (!navigator.mediaDevices) return;
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    });
    await loginAsAdmin(context.request);

    await page.goto('/checkin');
    await page.getByRole('button', { name: 'Kamera starten' }).click();

    await expect(page.getByRole('alert')).toContainText('Kamerazugriff verweigert');
    await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();

    const manual = page.getByLabel('Check-in-Link');
    await expect(manual).toBeVisible();
    await expect(manual).toBeEditable();
  });
});
