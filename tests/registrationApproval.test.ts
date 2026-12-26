import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('Zugangsanfrage genehmigen, auch nach früher abgebrochener Freigabe', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-approve-'));
  process.chdir(dir);
  Object.assign(process.env, {
    ADMIN_PASSWORD: 'TemporaryFixturePassword1!', JWT_SECRET: 'isolated-test-session-secret-not-for-production',
  });
  const { approveRegistration: approve, findRegistration, finishRegistration, deletePerson } = await import('../src/services/registrationService.ts');
  const approveRegistration = (database: any, id: number) => approve(database, id, (text) => `verschlüsselt:${text}`);

  // Stand der Live-Datenbank nachstellen: Spalte fehlt, Person ist schon da.
  const { getTeamDb } = await import('../src/db/index.ts');
  const old = getTeamDb('1');
  old.exec('ALTER TABLE registration_requests DROP COLUMN person_id');
  old.prepare("INSERT INTO registration_requests (name) VALUES ('Max Mustermann')").run();
  const left = Number(old.prepare("INSERT INTO persons (name, username) VALUES ('Max Mustermann', 'max.mustermann')").run().lastInsertRowid);
  old.close();

  const db: any = getTeamDb('1'); // neu öffnen = Migrationen laufen erneut
  t.after(() => {
    db.close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const max = db.prepare("SELECT id FROM registration_requests WHERE name = 'Max Mustermann'").get().id;
  const { code, personId } = approveRegistration(db, max);
  assert.equal(personId, left);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM persons WHERE name = 'Max Mustermann'").get().n, 1);
  assert.throws(() => approveRegistration(db, max), /bereits genehmigt/);
  finishRegistration(db, findRegistration(db, code, 'maxi'), 'maxi', { passwordHash: 'hash' });
  assert.equal(db.prepare('SELECT username FROM persons WHERE id = ?').get(left).username, 'maxi');

  const request = (name: string) => Number(db.prepare('INSERT INTO registration_requests (name) VALUES (?)').run(name).lastInsertRowid);
  assert.ok(approveRegistration(db, request('Erika Muster')).personId > left);

  // Gelöscht heißt gelöscht: Der verschickte Link gilt dann nicht mehr.
  const gone = approveRegistration(db, request('Paul Weg'));
  deletePerson(db, gone.personId);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM persons WHERE name = 'Paul Weg'").get().n, 0);
  assert.throws(() => findRegistration(db, gone.code, 'paul'), /nicht genehmigter/);

  // Ein bestehendes Mitglied mit gleichem Namen wird nie übernommen.
  const taken = request('Max Mustermann');
  assert.throws(() => approveRegistration(db, taken), /bereits vergeben/);
  assert.equal(db.prepare('SELECT status FROM registration_requests WHERE id = ?').get(taken).status, 'pending');
  assert.throws(() => approveRegistration(db, 9999), /nicht gefunden/);
});
