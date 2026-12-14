import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { openTestDb } from './helpers/e2eDb.ts';

/**
 * K2 — Banner-Bilder:
 *  - Responsive Varianten (480/960/1330, WebP + JPG) werden ausgeliefert
 *  - ProfileBanner rendert mit srcset (WebP zuerst) + loading="lazy"
 *    (Calling-Card wird für die Admin-Person geseedet und danach zurückgesetzt)
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

test.describe('Banner-Bilder (K2)', () => {
  test('Varianten werden ausgeliefert', async ({ request }) => {
    for (const file of [
      'shop-banner-wolf-480.webp',
      'shop-banner-wolf-960.webp',
      'shop-banner-wolf-1330.webp',
      'shop-banner-wolf-480.jpg',
    ]) {
      const res = await request.get(`/${file}`);
      expect(res.status(), file).toBe(200);
      expect(res.headers()['content-type']).toContain(file.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    }
  });

  test('ProfileBanner rendert srcset + lazy', async ({ page, context }) => {
    // Calling-Card für die Admin-Person setzen (Wolf-Banner).
    const db = await openTestDb();
    const adminPerson = db.prepare('SELECT person_id FROM admin_users ORDER BY id LIMIT 1').get() as { person_id: number };
    db.prepare(
      `UPDATE persons SET equipped_calling_card = 'bg-[url(/shop-banner-wolf.jpg)] bg-cover bg-center border-white/20 shadow-black/60 text-white' WHERE id = ?`
    ).run(adminPerson.person_id);
    db.close();

    await context.request.get('/api/health');
    const login = await context.request.post('/api/auth/login', {
      data: { username: process.env.ADMIN_USERNAME || 'admin', password: loadEnvValue('ADMIN_PASSWORD') },
    });
    expect(login.status()).toBe(200);

    await page.goto('/');
    const bannerImg = page.locator('[aria-label="Profilbanner"] img');
    await expect(bannerImg).toBeVisible({ timeout: 15000 });

    const srcset = await bannerImg.getAttribute('srcset');
    expect(srcset).toContain('shop-banner-wolf-480.jpg');
    expect(srcset).toContain('shop-banner-wolf-960.jpg');
    expect(srcset).toContain('shop-banner-wolf-1330.jpg');
    expect(await bannerImg.getAttribute('loading')).toBe('lazy');
    expect(await bannerImg.getAttribute('sizes')).toBeTruthy();

    // WebP-Quelle mit srcset vorhanden
    const webpSource = page.locator('[aria-label="Profilbanner"] source[type="image/webp"]');
    expect(await webpSource.getAttribute('srcset')).toContain('shop-banner-wolf-480.webp');

    // Cleanup: Calling-Card zurücksetzen.
    const db2 = await openTestDb();
    db2.prepare('UPDATE persons SET equipped_calling_card = NULL WHERE id = ?').run(adminPerson.person_id);
    db2.close();
  });
});
