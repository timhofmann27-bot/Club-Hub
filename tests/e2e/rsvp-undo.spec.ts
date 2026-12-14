import { test, expect } from '@playwright/test';
import path from 'path';
import { openTestDb } from './helpers/e2eDb.ts';

/**
 * RSVP-Undo-Zyklus (B2) — testet den Server-Roundtrip des Undo über die
 * öffentliche Token-Route:
 *   1. Zusage mit Gästen + Kommentar abgeben        → status=yes, guests=2
 *   2. Antwort zurücknehmen (status=pending)        → status=pending, guests=0,
 *                                                     comment=NULL, responded_at=NULL
 *   3. Ungültiger Status wird abgelehnt (400)
 *   4. XP wird nur für die allererste Antwort vergeben (kein Undo-Farming)
 *
 * Die Route verlangt Login und akzeptiert nur den eigenen Token (öffentliche
 * Einladungslinks gibt es nicht mehr). Der Test meldet sich per signiertem
 * Personen-JWT (Bearer) an. Seed- und Prüfdaten laufen direkt über
 * better-sqlite3, alles wird am Ende aufgeräumt.
 */

const TOKEN = 'e2e-undo-test-token';
const ENV_PATH = path.resolve(__dirname, '../../.env.local');

async function personBearer(id: number, name: string) {
  const fs = await import('fs');
  const jwt = (await import('jsonwebtoken')).default as any;
  const secret = fs.readFileSync(ENV_PATH, 'utf8').split('\n')
    .find((l: string) => l.startsWith('JWT_SECRET='))?.slice('JWT_SECRET='.length).trim();
  return jwt.sign({ id, name, type: 'person' }, secret, { expiresIn: '10m' });
}

test.describe('RSVP-Undo', () => {
  let eventId = 0;
  let personId = 0;
  let otherPersonId = 0;

  test.beforeAll(async () => {
    const db = await openTestDb();
    // Eindeutige Seed-Daten (nur Spalten, die es garantiert gibt).
    const event = db.prepare(
      `INSERT INTO events (title, description, date, location, type)
       VALUES (?, ?, ?, ?, 'event')`
    ).run('E2E-Undo-Testaktion', 'wird nach dem Test gelöscht', '2099-01-01T10:00:00', 'Testort');
    eventId = Number(event.lastInsertRowid);

    const person = db.prepare(`INSERT INTO persons (name) VALUES (?)`).run('E2E-Undo-Person');
    personId = Number(person.lastInsertRowid);
    // Zweite, echte Person ohne Einladung: prüft „fremder Token → 404“.
    otherPersonId = Number(db.prepare(`INSERT INTO persons (name) VALUES (?)`).run('E2E-Undo-Fremd').lastInsertRowid);
    // xp-Spalte existiert per Migration; falls nicht, schlägt das UPDATE fehl → Test bricht sichtbar.
    db.prepare('UPDATE persons SET xp = 0 WHERE id = ?').run(personId);

    db.prepare(
      `INSERT INTO invitees (event_id, person_id, name_snapshot, token, status)
       VALUES (?, ?, ?, ?, 'pending')`
    ).run(eventId, personId, 'E2E-Undo-Person', TOKEN);
    db.close();
  });

  test.afterAll(async () => {
    const db = await openTestDb();
    db.prepare('DELETE FROM invitees WHERE token = ?').run(TOKEN);
    db.prepare('DELETE FROM notifications WHERE link = ?').run(`/events/${eventId}`);
    db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    db.prepare('DELETE FROM persons WHERE id IN (?, ?)').run(personId, otherPersonId);
    db.close();
  });

  test('Zusage → Undo → wieder Zusage vergibt XP nur einmal', async ({ request }) => {
    // CSRF: GET setzt den csrf_token-Cookie, der bei jedem POST als
    // X-CSRF-Token-Header zurück muss (app.use('/api', csrfProtection())).
    await request.get('/api/health');
    const state = await request.storageState();
    const csrfToken = state.cookies.find((c) => c.name === 'csrf_token')?.value ?? '';
    expect(csrfToken).not.toBe('');

    const bearer = await personBearer(personId, 'E2E-Undo-Person');
    const respond = (body: Record<string, unknown>, auth: string | null = bearer) =>
      request.post(`/api/public/invite/${TOKEN}/respond`, {
        data: body,
        headers: { 'X-CSRF-Token': csrfToken, ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      });

    // --- 0. Ohne Login → 401, unbekannte/gelöschte Person → 401 (requirePersonAuth),
    //        fremde echte Person → 404 (Token wird nicht bestätigt) ---
    expect((await respond({ status: 'yes' }, null)).status()).toBe(401);
    expect((await respond({ status: 'yes' }, await personBearer(personId + 100000, 'Unbekannt'))).status()).toBe(401);
    expect((await respond({ status: 'yes' }, await personBearer(otherPersonId, 'E2E-Undo-Fremd'))).status()).toBe(404);

    // --- 1. Erste Zusage mit Gästen + Kommentar ---
    let res = await respond({ status: 'yes', guests_count: 2, comment: 'Komm mit Freunden' });
    expect(res.status()).toBe(200);
    let db = await openTestDb();
    let row: any = db.prepare('SELECT status, guests_count, comment, responded_at FROM invitees WHERE token = ?').get(TOKEN);
    expect(row.status).toBe('yes');
    expect(row.guests_count).toBe(2);
    expect(row.responded_at).not.toBeNull();
    const xpAfterFirst = (db.prepare('SELECT xp FROM persons WHERE id = ?').get(personId) as any).xp;
    expect(xpAfterFirst).toBeGreaterThanOrEqual(25);
    db.close();

    // --- 2. Antwort zurücknehmen (Undo) ---
    res = await respond({ status: 'pending' });
    expect(res.status()).toBe(200);
    db = await openTestDb();
    row = db.prepare('SELECT status, guests_count, comment, responded_at FROM invitees WHERE token = ?').get(TOKEN);
    expect(row.status).toBe('pending');
    expect(row.guests_count).toBe(0);
    expect(row.comment).toBeNull();
    expect(row.responded_at).toBeNull();
    db.close();

    // --- 3. Ungültiger Status → 400 ---
    res = await respond({ status: 'vielleicht' });
    expect(res.status()).toBe(400);

    // --- 4. Erneute Zusage nach Undo → KEINE weiteren XP (kein Farming) ---
    res = await respond({ status: 'yes' });
    expect(res.status()).toBe(200);
    db = await openTestDb();
    const xpAfterSecond = (db.prepare('SELECT xp FROM persons WHERE id = ?').get(personId) as any).xp;
    expect(xpAfterSecond).toBe(xpAfterFirst);
    db.close();
  });
});
