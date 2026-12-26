import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';
import { addTestAccount, openTestDb, removeTestAccount } from './helpers/e2eDb.ts';

/**
 * Satzung: Strafenkatalog + Strafen (/satzung, alter Pfad /strafenkatalog leitet um):
 *   1. Admin legt einen Eintrag an (Verstoß, Beschreibung, Sachstrafe – keine Punkte)
 *      und vergibt ihn über „Vergeben“ an eine Testperson → DB-Zeile offen, mit Snapshot.
 *   2. Mitglied sieht den Katalog nur lesend; eigene Strafen stehen unter „Für mich“.
 *   3. Admin setzt die Strafe im Reiter „Strafen“ auf „Erledigt“ → nicht mehr offen.
 *   4. Die Mitglieder-Seite hat keine Strike-Funktionen mehr.
 *   5. Geldstrafe: Eintrag mit Betrag (Umschalter „Geldbetrag“) → vergeben →
 *      offene Summe im Reiter „Strafen“ und beim Mitglied → „Bezahlt“.
 * Seriell, weil die Schritte aufeinander aufbauen. Räumt alles am Ende auf.
 */

const ENV_LOCAL = path.resolve(__dirname, '../../.env.local');

function loadEnvValue(key: string): string {
  const raw = readFileSync(ENV_LOCAL, 'utf-8');
  const match = raw.split('\n').find((line) => line.startsWith(`${key}=`));
  if (!match) throw new Error(`${key} fehlt in .env.local`);
  return match.slice(key.length + 1).trim();
}

async function loginAsAdmin(request: import('@playwright/test').APIRequestContext) {
  await request.get('/api/health'); // CSRF-Cookie
  const login = await request.post('/api/auth/login', {
    data: { username: process.env.ADMIN_USERNAME || 'admin', password: loadEnvValue('ADMIN_PASSWORD') },
  });
  expect(login.status()).toBe(200);
}

async function personToken(id: number, name: string) {
  const jwt = (await import('jsonwebtoken')).default as any;
  return jwt.sign({ id, name, type: 'person' }, loadEnvValue('JWT_SECRET'), { expiresIn: '10m' });
}

test.describe.serial('Strafenkatalog und Strafen', () => {
  const stamp = Date.now();
  const title = `E2E-Zu spät ${stamp}`;
  const inactiveTitle = `E2E-Alte Regel ${stamp}`;
  const personName = `E2E Strafen-Person ${stamp}`;
  const sachstrafe = `Kuchen ${stamp}`;
  const moneyTitle = `E2E-Nicht abgestimmt ${stamp}`;
  let personId = 0;

  test.beforeAll(async () => {
    const db = await openTestDb();
    personId = Number(
      db.prepare('INSERT INTO persons (name, username) VALUES (?, ?)').run(personName, `e2e-strafe-${stamp}`).lastInsertRowid
    );
    db.prepare('INSERT INTO penalty_catalog (title, is_active) VALUES (?, 0)').run(inactiveTitle);
    db.close();
    await addTestAccount(personId, `e2e-strafe-${stamp}`);
  });

  test.afterAll(async () => {
    const db = await openTestDb();
    db.prepare('DELETE FROM penalties WHERE person_id = ?').run(personId);
    db.prepare("DELETE FROM notifications WHERE user_type = 'person' AND user_id = ?").run(personId);
    db.prepare('DELETE FROM persons WHERE id = ?').run(personId);
    db.prepare('DELETE FROM penalty_catalog WHERE title IN (?, ?, ?)').run(title, inactiveTitle, moneyTitle);
    db.close();
    await removeTestAccount(personId);
  });

  test('Admin legt Eintrag an und vergibt ihn', async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsAdmin(context.request);

    await page.goto('/satzung');
    await expect(page.getByRole('heading', { name: 'Strafenkatalog' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Strafen' })).toBeVisible();
    await expect(page.getByText(inactiveTitle)).toBeVisible();

    await page.getByRole('button', { name: /^Eintrag( anlegen)?$/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Neuer Eintrag' });
    await dialog.getByLabel('Verstoß').fill(title);
    await dialog.getByLabel('Beschreibung (optional)').fill('Mehr als 15 Minuten nach Treffpunkt-Zeit.');
    await expect(dialog.getByLabel(/Punkte/)).toHaveCount(0);
    await dialog.getByLabel('Sachstrafe (optional)').fill(sachstrafe);
    await dialog.getByRole('button', { name: 'Speichern' }).click();

    await expect(page.getByText('Eintrag angelegt')).toBeVisible();
    const card = page.locator('li').filter({ has: page.getByRole('heading', { name: title }) });
    await expect(card).toBeVisible();

    // Inaktive Einträge lassen sich nicht vergeben.
    const inactiveCard = page.locator('li').filter({ hasText: inactiveTitle });
    await expect(inactiveCard.getByRole('button', { name: 'Vergeben' })).toHaveCount(0);

    await card.getByRole('button', { name: 'Vergeben' }).click();
    const sheet = page.getByRole('dialog', { name: 'Strafe vergeben' });
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Mitglieder suchen').fill(personName);
    await sheet.getByRole('button', { name: new RegExp(personName) }).click();
    await sheet.getByLabel('Notiz (optional)').fill('Beim Aufbau');
    await sheet.getByRole('button', { name: '1 vergeben' }).click();
    await expect(page.getByText('Strafe vergeben', { exact: true }).first()).toBeVisible();

    // Nach dem Vergeben springt die Seite auf den Reiter „Strafen“.
    await expect(page.getByRole('tab', { name: 'Strafen' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(personName)).toBeVisible();

    const db = await openTestDb();
    const entry = db.prepare('SELECT id FROM penalty_catalog WHERE title = ?').get(title) as any;
    const rows = db.prepare('SELECT * FROM penalties WHERE person_id = ?').all(personId) as any[];
    db.close();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('open');
    expect(rows[0].catalog_id).toBe(entry.id);
    expect(rows[0].title).toBe(title);
    expect(rows[0].in_kind_penalty).toBe(sachstrafe);
    expect(rows[0].note).not.toBe('Beim Aufbau'); // verschlüsselt gespeichert
  });

  test('Mitglied kann den Katalog direkt öffnen, Profil und Dashboard blenden Strafen aus', async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const token = await personToken(personId, personName);
    await context.addCookies([{ name: 'vereinsrunde_person_token', value: token, url: baseURL! }]);

    expect((await context.request.get('/api/admin/penalties')).status()).toBe(403);
    const own = await context.request.get('/api/public/my-penalties');
    expect(own.status()).toBe(200);
    const ownRows = (await own.json()) as any[];
    expect(ownRows).toHaveLength(1);
    expect(ownRows[0].note).toBe('Beim Aufbau');

    await page.goto('/satzung');
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByText(inactiveTitle)).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Strafen' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Vergeben' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /bearbeiten/ })).toHaveCount(0);

    // Eigene Strafen stehen unter „Für mich“.
    await page.getByRole('tab', { name: 'Für mich' }).click();
    await expect(page.getByText('Meine Strafen')).toBeVisible();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await expect(page.getByText('Meine Beiträge')).toBeVisible();

    await page.goto('/dashboard');
    await expect(page.getByText('Offene Strafe', { exact: true })).toHaveCount(0);
    await expect(page.getByText(sachstrafe)).toHaveCount(0);

    await page.goto('/profil');
    await expect(page.getByText('Meine Strafen')).toHaveCount(0);
  });

  test('Admin setzt „Erledigt“ → Hinweis verschwindet; keine Strikes mehr bei Mitgliedern', async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsAdmin(context.request);

    await page.goto('/satzung');
    await page.getByRole('tab', { name: 'Strafen' }).click();
    const row = page.locator('li').filter({ hasText: personName });
    await expect(row.getByText('Offen', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Erledigt' }).click();
    await expect(page.getByText('Als erledigt markiert')).toBeVisible();

    const db = await openTestDb();
    const done = db.prepare('SELECT status, resolved_at FROM penalties WHERE person_id = ?').get(personId) as any;
    db.close();
    expect(done.status).toBe('done');
    expect(done.resolved_at).toBeTruthy();

    await page.goto('/persons');
    await page.getByRole('button', { name: 'Weitere Aktionen' }).first().click();
    await expect(page.getByRole('menuitem', { name: /Strikes/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Aktive Abmahnungen')).toHaveCount(0);

    // Mitglied: Strafe steht unter „Für mich“ als erledigt, nicht mehr offen.
    await context.clearCookies();
    const token = await personToken(personId, personName);
    await context.addCookies([{ name: 'vereinsrunde_person_token', value: token, url: baseURL! }]);
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('Offene Strafe', { exact: true })).toHaveCount(0);
    await page.goto('/satzung?tab=meine');
    await expect(page.getByText('Meine Strafen')).toBeVisible();
    const ownRow = page.locator('li').filter({ hasText: title });
    await expect(ownRow.getByText('Erledigt', { exact: true })).toBeVisible();
    await expect(ownRow.getByText('Offen', { exact: true })).toHaveCount(0);
  });

  test('Geldstrafe: Betrag anlegen, vergeben, offene Summe, „Bezahlt“', async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsAdmin(context.request);

    await page.goto('/satzung');
    await page.getByRole('button', { name: /^Eintrag( anlegen)?$/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Neuer Eintrag' });
    await dialog.getByLabel('Verstoß').fill(moneyTitle);
    await dialog.getByRole('tab', { name: 'Geldbetrag' }).click();
    await expect(dialog.getByLabel('Sachstrafe (optional)')).toHaveCount(0);
    const amount = dialog.getByLabel('Betrag in Euro');
    await amount.fill('abc');
    await expect(dialog.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await amount.fill('7,50');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Eintrag angelegt')).toBeVisible();

    const card = page.locator('li').filter({ has: page.getByRole('heading', { name: moneyTitle }) });
    await expect(card.getByText('Geldstrafe')).toBeVisible();
    await expect(card.getByText('7,50 €')).toBeVisible();

    await card.getByRole('button', { name: 'Vergeben' }).click();
    const sheet = page.getByRole('dialog', { name: 'Strafe vergeben' });
    await sheet.getByLabel('Mitglieder suchen').fill(personName);
    await sheet.getByRole('button', { name: new RegExp(personName) }).click();
    await sheet.getByRole('button', { name: '1 vergeben' }).click();
    await expect(page.getByRole('tab', { name: 'Strafen' })).toHaveAttribute('aria-selected', 'true');

    let db = await openTestDb();
    const row = db.prepare('SELECT amount_cents, in_kind_penalty FROM penalties WHERE person_id = ? AND title = ?').get(personId, moneyTitle) as any;
    db.close();
    expect(row).toEqual({ amount_cents: 750, in_kind_penalty: null });

    // Offene Summe (es können weitere offene Geldstrafen anderer Mitglieder existieren).
    await expect(page.getByText(/· \d+ Geldstrafen?$/)).toBeVisible();

    // Mitglied sieht Betrag und „Noch zu zahlen“.
    const memberContext = await page.context().browser()!.newContext({ baseURL });
    await memberContext.addCookies([{ name: 'vereinsrunde_person_token', value: await personToken(personId, personName), url: baseURL! }]);
    const memberPage = await memberContext.newPage();
    await memberPage.setViewportSize({ width: 390, height: 844 });
    await memberPage.goto('/satzung?tab=meine');
    await expect(memberPage.getByText('Noch zu zahlen')).toBeVisible();
    await expect(memberPage.getByText('7,50 €').first()).toBeVisible();

    // Admin: „Bezahlt“.
    const listRow = page.locator('li').filter({ hasText: personName }).filter({ hasText: moneyTitle });
    await listRow.getByRole('button', { name: 'Bezahlt' }).click();
    await expect(page.getByText('Als bezahlt markiert')).toBeVisible();
    db = await openTestDb();
    expect((db.prepare('SELECT status FROM penalties WHERE person_id = ? AND title = ?').get(personId, moneyTitle) as any).status).toBe('done');
    db.close();

    await memberPage.reload();
    await expect(memberPage.getByText('Noch zu zahlen')).toHaveCount(0);
    await expect(memberPage.getByText('Bezahlt', { exact: true }).first()).toBeVisible();
    await memberContext.close();
  });
});
