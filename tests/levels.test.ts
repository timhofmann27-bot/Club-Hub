import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('Level: Punkte pro Anlass einmal, pro Verein abschaltbar', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-levels-'));
  process.chdir(dir);
  Object.assign(process.env, { ADMIN_USERNAME: 'chef', ADMIN_PASSWORD: 'AdminPasswort-1', JWT_SECRET: 'isolated-test-session-secret-not-for-production' });
  const { getTeamDb } = await import('../src/db/index.ts');
  const { runInTeam } = await import('../src/db/teams.ts');
  const { teamContext } = await import('../src/api/session.ts');
  const { getAccountsDb } = await import('../src/db/accounts.ts');
  const { initSchema } = await import('../src/db/schema.ts');
  const { accountOfPerson } = await import('../src/services/accountService.ts');
  const { awardXP } = await import('../src/api/helpers.ts');
  const { publicRouter } = await import('../src/api/routes/member.ts');
  const { default: jwt } = await import('jsonwebtoken');
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');

  const db = getTeamDb('1');
  const personId = db.prepare('SELECT person_id FROM admin_users').pluck().get() as number;
  const eventId = Number(db.prepare("INSERT INTO events (title, date, location) VALUES ('Training', '2020-01-01T10:00', 'Platz')").run().lastInsertRowid);
  db.prepare("INSERT INTO invitees (event_id, person_id, name_snapshot, token, status, checked_in) VALUES (?, ?, 'chef', 'tok', 'yes', 1)").run(eventId, personId);
  const itemId = Number(db.prepare("INSERT INTO checklists (event_id, item_name) VALUES (?, 'Bälle')").run(eventId).lastInsertRowid);

  const app = express();
  app.use(express.json(), cookieParser(), teamContext);
  app.use('/api/public', publicRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    db.close();
    getAccountsDb().close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const token = jwt.sign({ type: 'account', aid: accountOfPerson(personId, '1')!.id }, process.env.JWT_SECRET!, { expiresIn: '5m' });
  const call = async (route: string, method = 'GET', body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/public${route}`, {
      method, headers: { 'Content-Type': 'application/json', Cookie: `club_hub_session=${token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() as any };
  };
  const xp = () => db.prepare('SELECT xp FROM persons WHERE id = ?').pluck().get(personId) as number;

  await t.test('Aufgabe abgeben und wieder übernehmen bringt nichts extra', async () => {
    const before = xp();
    for (const step of ['claim', 'unclaim', 'claim']) {
      assert.equal((await call(`/invite/tok/checklist/${itemId}/${step}`, 'PUT')).status, 200);
    }
    assert.equal(xp(), before + 50);
  });

  await t.test('Bewertung ändern bringt nichts extra', async () => {
    const before = xp();
    for (const stars of [3, 5]) assert.equal((await call(`/events/${eventId}/rate`, 'POST', { stars })).status, 200);
    assert.equal(xp(), before + 10);
    assert.equal(db.prepare('SELECT stars FROM event_ratings').pluck().get(), 5);
  });

  await t.test('vor dem Update Belohntes gilt nach dem Start als vergeben', () => {
    db.prepare('DELETE FROM xp_awards').run();
    initSchema(db, { seedAdmin: true });
    assert.deepEqual(db.prepare('SELECT reason, ref_id FROM xp_awards ORDER BY reason').all(),
      [{ reason: 'checklist', ref_id: itemId }, { reason: 'rating', ref_id: eventId }]);
  });

  await t.test('ausgeschaltet: keine Level, keine Rangliste, keine Meldung', async () => {
    assert.equal(typeof (await call('/profile')).body.xp, 'number');
    assert.equal((await call('/leaderboard')).body.length, 1);
    db.prepare("INSERT INTO system_settings (key, value) VALUES ('levels_enabled', '0')").run();
    const notes = () => db.prepare("SELECT COUNT(*) FROM notifications WHERE title = 'Level-up!'").pluck().get();
    const count = notes();
    const before = xp();
    runInTeam('1', () => awardXP(personId, 100));
    assert.equal(notes(), count);
    assert.equal(xp(), before + 100, 'Punkte laufen weiter, falls der Verein Level wieder einschaltet');
    assert.deepEqual((await call('/leaderboard')).body, []);
    for (const route of ['/profile', `/profile/${personId}`]) {
      const { status, body } = await call(route);
      assert.equal(status, 200, route);
      assert.equal('xp' in body, false, route);
    }
    assert.equal('xp' in (await call('/members')).body[0], false);
    assert.equal('xp' in (await call('/check')).body.user, false);
  });
});
