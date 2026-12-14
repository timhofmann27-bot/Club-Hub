import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * Profil-QR (E1) — GET /api/public/profile-qr:
 *  - liefert ein PNG (default) bzw. SVG (?format=svg) mit dem Profil-Link
 *  - eigene Person ohne ?id (requirePersonAuth fällt wie beim Push-Test auf
 *    den Admin-Login zurück → Person 1)
 *  - unbekannte Person → 404
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

test.describe('Profil-QR (E1)', () => {
  test('liefert QR für die eigene Person und 404 für Unbekannte', async ({ context, playwright }) => {
    const loginRes = await context.request.post('/api/auth/login', {
      data: {
        username: process.env.ADMIN_USERNAME || 'admin',
        password: loadEnvValue('ADMIN_PASSWORD'),
      },
    });
    expect(loginRes.status()).toBe(200);

    // PNG (default)
    const png = await context.request.get('/api/public/profile-qr');
    expect(png.status()).toBe(200);
    expect(png.headers()['content-type']).toContain('image/png');
    const pngBody = await png.body();
    // PNG-Signatur (8 Bytes) prüfen
    expect(pngBody.slice(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(pngBody.length).toBeGreaterThan(200);

    // SVG
    const svg = await context.request.get('/api/public/profile-qr?format=svg');
    expect(svg.status()).toBe(200);
    expect(svg.headers()['content-type']).toContain('image/svg+xml');
    const svgBody = await svg.text();
    expect(svgBody.trimStart().startsWith('<svg')).toBe(true);

    // Unbekannte Person
    const missing = await context.request.get('/api/public/profile-qr?id=999999');
    expect(missing.status()).toBe(404);

    // Ohne Login → 401/403 (frischer Kontext ohne Session-Cookie)
    const anonCtx = await playwright.request.newContext({ baseURL: 'http://localhost:3001' });
    const anon = await anonCtx.get('/api/public/profile-qr');
    expect([401, 403]).toContain(anon.status());
    await anonCtx.dispose();
  });
});
