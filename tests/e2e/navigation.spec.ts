import { test, expect, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { addTestAccount, openTestDb, removeTestAccount } from './helpers/e2eDb.ts';

/**
 * App-Aufbau (src/lib/navigation.ts):
 *   1. Seitenmenü je Rolle: Mitglieder sehen App + Ich, Admins zusätzlich
 *      Verwaltung → Orga-Übersicht; kein eigener Check-in-Menüpunkt.
 *   2. Alte URLs leiten auf die neuen Orte weiter (Lesezeichen, Push-Links).
 *   3. „Aktion bearbeiten“ öffnet direkt auf der Aktionsseite.
 *   4. Mitglieder dürfen den Check-in-Scanner öffnen, aber nicht /orga.
 * Anmeldung über selbst signierte Cookies – schont das Login-Limit.
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');
const BASE = 'http://localhost:3001';

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

async function sign(payload: object): Promise<string> {
  const jwt = (await import('jsonwebtoken')).default as any;
  return jwt.sign(payload, loadEnvValue('JWT_SECRET'), { expiresIn: '10m' });
}

test.describe.serial('Navigation und Weiterleitungen', () => {
  const stamp = Date.now();
  let admin: { id: number; username: string };
  let memberId = 0;
  let eventId = 0;

  test.beforeAll(async () => {
    const db = await openTestDb();
    admin = db.prepare('SELECT id, username FROM admin_users ORDER BY id LIMIT 1').get();
    memberId = Number(
      db.prepare('INSERT INTO persons (name, username) VALUES (?, ?)').run(`E2E Nav ${stamp}`, `e2e-nav-${stamp}`).lastInsertRowid,
    );
    eventId = Number(
      db.prepare('INSERT INTO events (title, date, location) VALUES (?, ?, ?)')
        .run(`E2E Nav-Aktion ${stamp}`, '2099-06-01T10:00', 'Testort').lastInsertRowid,
    );
    db.close();
    await addTestAccount(memberId, `e2e-nav-${stamp}`);
  });

  test.afterAll(async () => {
    const db = await openTestDb();
    db.prepare('DELETE FROM invitees WHERE event_id = ? OR person_id = ?').run(eventId, memberId);
    db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    db.prepare("DELETE FROM notifications WHERE user_type = 'person' AND user_id = ?").run(memberId);
    db.prepare('DELETE FROM persons WHERE id = ?').run(memberId);
    db.close();
    await removeTestAccount(memberId);
  });

  async function asAdmin(context: BrowserContext) {
    await context.addCookies([{ name: 'vereinsrunde_admin_token', value: await sign({ id: admin.id, username: admin.username, v: 1 }), url: BASE }]);
  }

  async function asMember(context: BrowserContext) {
    await context.addCookies([{ name: 'vereinsrunde_person_token', value: await sign({ id: memberId, name: `E2E Nav ${stamp}`, type: 'person' }), url: BASE }]);
  }

  test('Seitenmenü: Mitglied sieht App und Ich', async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await asMember(context);
    await page.goto('/');
    await page.getByRole('button', { name: 'Weitere Bereiche öffnen' }).click();
    const menu = page.getByRole('navigation', { name: 'Hauptmenü' });
    for (const label of ['Termine', 'Kalender', 'Pinnwand', 'Mitglieder', 'Mein Profil', 'Einstellungen']) {
      await expect(menu.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
    await expect(menu.getByRole('link', { name: 'Orga-Übersicht' })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: /Check-in|Shop|Strafenkatalog/ })).toHaveCount(0);
  });

  test('Seitenmenü: Admin sieht zusätzlich die Orga-Übersicht', async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await asAdmin(context);
    await page.goto('/');
    await page.getByRole('button', { name: 'Weitere Bereiche öffnen' }).click();
    const menu = page.getByRole('navigation', { name: 'Hauptmenü' });
    await expect(menu.getByText('Verwaltung', { exact: true })).toBeVisible();
    await menu.getByRole('link', { name: 'Orga-Übersicht' }).click();
    await expect(page).toHaveURL(/\/orga$/);
    await expect(page.getByRole('heading', { name: 'Orga-Übersicht' }).first()).toBeVisible();
  });

  test('Alte URLs leiten weiter', async ({ page, context }) => {
    await asAdmin(context);
    const cases: Array<[string, RegExp]> = [
      ['/stats', /\/orga#statistik$/],
      ['/admin/suggestions', /\/orga#vorschlaege$/],
      ['/?admin=1', /\/orga$/],
      ['/admin/shop', /\/shop\?tab=bestellungen$/],
      ['/persons/requests', /\/persons\?tab=anfragen$/],
      ['/registration-requests', /\/persons\?tab=anfragen$/],
      ['/persons?ansicht=stuetzpunkte', /\/persons\?tab=stuetzpunkte$/],
    ];
    for (const [from, to] of cases) {
      await page.goto(from);
      await expect(page, `${from} → ${to}`).toHaveURL(to);
    }
    await expect(page.getByRole('tab', { name: 'Stützpunkte' })).toHaveAttribute('aria-selected', 'true');

    await page.goto('/einstellungen?tab=system');
    await expect(page.getByRole('tab', { name: 'Verein' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Einladungs-Links', { exact: true })).toBeVisible();
  });

  test('Aktion bearbeiten öffnet auf der Aktionsseite', async ({ page, context }) => {
    await asAdmin(context);
    await page.goto(`/?bearbeiten=${eventId}`);
    await expect(page).toHaveURL(new RegExp(`/events/${eventId}`));
    const dialog = page.getByRole('dialog', { name: 'Aktion bearbeiten' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Titel')).toHaveValue(`E2E Nav-Aktion ${stamp}`);
  });

  test('Mitglied: Check-in-Scanner ja, Orga-Übersicht nein', async ({ page, context }) => {
    await asMember(context);
    await page.goto('/checkin');
    await expect(page).toHaveURL(/\/checkin$/);
    await expect(page.getByRole('heading', { name: 'Vor Ort einchecken' })).toBeVisible();

    await page.goto('/orga');
    await expect(page).not.toHaveURL(/\/orga/);
  });
});
