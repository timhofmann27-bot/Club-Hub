import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('Teams sind vollständig getrennt', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-teams-'));
  process.chdir(dir);
  Object.assign(process.env, {
    ADMIN_PASSWORD: 'TemporaryFixturePassword1!', JWT_SECRET: 'isolated-test-session-secret-not-for-production',
  });
  const { createTeamDb, db, getTeamDb, openAllTeams } = await import('../src/db/index.ts');
  const { currentTeamId, forEachTeam, listTeamIds, runInTeam, teamBackupDir, teamDir, teamFilesDir } = await import('../src/db/teams.ts');
  t.after(() => {
    for (const id of ['1', 'zwei']) getTeamDb(id).close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const inTeam = <T>(id: string, fn: () => T) => runInTeam(id, fn);
  const titles = () => (db.prepare('SELECT title FROM events ORDER BY id').all() as { title: string }[]).map((e) => e.title);
  const addEvent = (title: string) => Number(db.prepare("INSERT INTO events (title, date, location) VALUES (?, '2027-01-01', 'x')").run(title).lastInsertRowid);

  await t.test('ohne Team-Kontext gibt es keinen Zugriff', () => {
    assert.throws(() => db.prepare('SELECT 1'), /Kein Team-Kontext/);
    assert.throws(() => currentTeamId(), /Kein Team-Kontext/);
    assert.throws(() => teamFilesDir('photos'), /Kein Team-Kontext/);
  });

  await t.test('ungültige Team-IDs werden abgelehnt', () => {
    for (const id of ['', '..', '../1', 'a/b', 'A', '-x', 'x'.repeat(41)]) {
      assert.throws(() => runInTeam(id, () => 1), /Ungültige Team-ID/, id);
      assert.throws(() => getTeamDb(id), /Ungültige Team-ID/, id);
      assert.throws(() => teamDir(id), /Ungültige Team-ID/, id);
    }
  });

  await t.test('gleiche IDs, getrennte Daten', () => {
    openAllTeams();
    assert.deepEqual(listTeamIds(), ['1']);
    assert.throws(() => getTeamDb('zwei'), /nicht gefunden/, 'nur ausdrücklich angelegte Teams');
    assert.deepEqual(listTeamIds(), ['1']);
    createTeamDb('zwei');
    assert.throws(() => createTeamDb('zwei'), /gibt es schon/);
    const first = inTeam('1', () => addEvent('Training FC'));
    const second = inTeam('zwei', () => addEvent('Chorprobe'));
    assert.equal(first, second);
    assert.deepEqual(inTeam('1', titles), ['Training FC']);
    assert.deepEqual(inTeam('zwei', titles), ['Chorprobe']);
    assert.deepEqual(listTeamIds(), ['1', 'zwei']);
    assert.ok(fs.existsSync(path.join(dir, 'data', 'data.db')));
  });

  await t.test('nur das erste Team bekommt den Admin des Betreibers', () => {
    const admins = () => (db.prepare('SELECT COUNT(*) n FROM admin_users').get() as { n: number }).n;
    assert.equal(inTeam('1', admins), 1);
    assert.equal(inTeam('zwei', admins), 0);
  });

  await t.test('gleichzeitige Anfragen vermischen sich nicht', async () => {
    const pause = () => new Promise((r) => setTimeout(r, Math.random() * 5));
    await Promise.all(Array.from({ length: 40 }, (_, i) => {
      const id = i % 2 ? '1' : 'zwei';
      return inTeam(id, async () => {
        await pause();
        const before = titles()[0];
        await pause();
        db.transaction(() => assert.equal(titles()[0], before))();
        assert.equal(currentTeamId(), id);
        assert.equal(before, id === '1' ? 'Training FC' : 'Chorprobe');
      });
    }));
  });

  await t.test('Hintergrundjobs laufen je Team, Fehler halten andere nicht auf', async () => {
    const seen: string[] = [];
    const realError = console.error;
    console.error = () => {};
    try {
      await forEachTeam('Test', async () => {
        seen.push(currentTeamId());
        if (currentTeamId() === '1') throw new Error('kaputt');
      });
    } finally {
      console.error = realError;
    }
    assert.deepEqual(seen, ['1', 'zwei']);
  });

  await t.test('Bilder und Backups liegen getrennt', () => {
    const folders = ['1', 'zwei'].map((id) => inTeam(id, () => [teamFilesDir('photos'), teamFilesDir('merch'), teamBackupDir()]));
    assert.equal(new Set(folders.flat()).size, 6);
  });

  await t.test('Backup-Skript sichert alle Teams samt Bildern', () => {
    fs.writeFileSync(path.join(inTeam('1', () => teamFilesDir('photos')), 'a.jpg'), 'bild-eins');
    fs.writeFileSync(path.join(inTeam('zwei', () => teamFilesDir('merch')), 'b.jpg'), 'bild-zwei');
    const run = () => execFileSync(process.execPath, [path.join(previousCwd, 'scripts/backup-db.js')], { cwd: dir, stdio: 'pipe' });
    for (let i = 0; i < 11; i++) run();
    for (const [root, title, file, text] of [
      ['backups', 'Training FC', 'photos/a.jpg', 'bild-eins'],
      ['backups/teams/zwei', 'Chorprobe', 'merch/b.jpg', 'bild-zwei'],
    ]) {
      const entries = fs.readdirSync(path.join(dir, root)).sort();
      const dbs = entries.filter((f) => f.startsWith('data-'));
      const files = entries.filter((f) => f.startsWith('files-'));
      assert.equal(dbs.length, 10);
      assert.equal(files.length, 10);
      assert.equal(fs.readFileSync(path.join(dir, root, files.at(-1)!, file), 'utf8'), text);
      assert.ok(fs.readFileSync(path.join(dir, root, dbs.at(-1)!)).includes(Buffer.from(title)));
      assert.ok(fs.statSync(path.join(dir, root, files.at(-1)!, file)).nlink > 1, 'unveränderte Bilder teilen sich den Platz');
    }
  });
});
