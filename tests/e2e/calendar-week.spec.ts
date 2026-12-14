import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';

/**
 * C3 — Kalender-Wochenansicht:
 *  - Umschalter Agenda / Woche / Monat vorhanden
 *  - „Woche“ zeigt 7 Tages-Spalten (Mo–So)
 *  - Tipp auf einen Tag öffnet die Tages-Agenda darunter („Alle Termine“)
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

test.describe('Kalender-Woche (C3)', () => {
  test('Wochenansicht umschalten und Tag wählen', async ({ page, context }) => {
    // Admin-Login (requirePersonAuth fällt auf den Admin-Token zurück).
    await context.request.get('/api/health');
    const login = await context.request.post('/api/auth/login', {
      data: { username: process.env.ADMIN_USERNAME || 'admin', password: loadEnvValue('ADMIN_PASSWORD') },
    });
    expect(login.status()).toBe(200);

    await page.goto('/kalender');
    await expect(page.locator('h1', { hasText: 'Kalender' })).toBeVisible({ timeout: 15000 });

    // Umschalter vorhanden
    const weekTab = page.getByRole('tab', { name: 'Woche' });
    await expect(weekTab).toBeVisible();

    // Woche ist Standard (seit dem Mobile-UX-Release 1.6.0)
    await expect(page.getByRole('tab', { name: 'Woche' })).toHaveAttribute('aria-selected', 'true');

    // → Woche: 7 Tages-Spalten
    await weekTab.click();
    const weekSection = page.locator('[aria-label="Wochenansicht"]');
    await expect(weekSection).toBeVisible();
    const dayButtons = weekSection.locator('button');
    expect(await dayButtons.count()).toBe(7);

    // Tag antippen → Tages-Agenda darunter erscheint
    await dayButtons.first().click();
    await expect(page.locator('button', { hasText: 'Alle Termine' })).toBeVisible();
  });
});
