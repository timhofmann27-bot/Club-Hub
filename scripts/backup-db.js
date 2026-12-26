#!/usr/bin/env node
// Backup aller Teams: Datenbank (Online-Backup, WAL-sicher) und Bilder.
//
//   backups/accounts-<zeit>.db          Konten aller Teams
//   backups/data-<zeit>.db              Team 1 (Datenbank)
//   backups/files-<zeit>/{photos,merch} Team 1 (Bilder)
//   backups/teams/<id>/…                weitere Teams, gleicher Aufbau
//
// Unveränderte Bilder werden mit dem vorigen Stand per Hardlink geteilt und
// brauchen keinen zusätzlichen Platz. Pro Team bleiben die letzten 10 Stände.
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

const DATA_DIR = path.join(process.cwd(), 'data');
const BACKUP_DIR = path.join(process.cwd(), 'backups');
const KEEP = 10;

const names = (dir, pattern) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => pattern.test(f)).sort() : []);

function backupFiles(sourceDir, targetDir, stamp) {
  const previous = names(targetDir, /^files-\d{4}-[\dTZ-]+$/).at(-1);
  const final = path.join(targetDir, `files-${stamp}`);
  const partial = `${final}.unvollstaendig`;
  let count = 0;
  for (const kind of ['photos', 'merch']) {
    const from = path.join(sourceDir, kind);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.join(partial, kind), { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const source = path.join(from, entry.name);
      const target = path.join(partial, kind, entry.name);
      const old = previous && path.join(targetDir, previous, kind, entry.name);
      try {
        const size = fs.statSync(source).size;
        // Bilder bekommen beim Hochladen einen Zufallsnamen und ändern sich nie.
        if (old && fs.existsSync(old) && fs.statSync(old).size === size) fs.linkSync(old, target);
        else fs.copyFileSync(source, target);
        count++;
      } catch (err) {
        if (err.code !== 'ENOENT') throw err; // während des Backups gelöscht
      }
    }
  }
  if (count > 0) fs.renameSync(partial, final);
  else fs.rmSync(partial, { recursive: true, force: true });
  return count;
}

function removeOld(targetDir) {
  for (const pattern of [/^accounts-.+\.db$/, /^data-.+\.db$/, /^files-\d{4}-[\dTZ-]+$/]) {
    for (const name of names(targetDir, pattern).slice(0, -KEEP)) {
      fs.rmSync(path.join(targetDir, name), { recursive: true, force: true });
      console.log('Altes Backup entfernt:', name);
    }
  }
}

async function backupDatabase(source, target) {
  const db = new Database(source, { fileMustExist: true });
  try {
    await db.backup(target);
  } finally {
    db.close();
  }
}

async function backupTeam(id, sourceDir, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(targetDir, `data-${stamp}.db`);
  await backupDatabase(path.join(sourceDir, 'data.db'), file);
  const count = backupFiles(sourceDir, targetDir, stamp);
  removeOld(targetDir);
  console.log(`Team ${id}: ${file} (${count} Bilder)`);
}

const teams = [['1', DATA_DIR, BACKUP_DIR]];
for (const id of names(path.join(DATA_DIR, 'teams'), /^[a-z0-9][a-z0-9-]{0,39}$/)) {
  const dir = path.join(DATA_DIR, 'teams', id);
  if (id !== '1' && fs.existsSync(path.join(dir, 'data.db'))) teams.push([id, dir, path.join(BACKUP_DIR, 'teams', id)]);
}

// Fehlt nur, wenn die App seit dem Umstieg auf Konten noch nicht lief.
const accounts = path.join(DATA_DIR, 'accounts.db');
if (fs.existsSync(accounts)) {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(BACKUP_DIR, `accounts-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
    await backupDatabase(accounts, file);
    console.log('Konten:', file);
  } catch (err) {
    console.error('Backup der Konten fehlgeschlagen:', err);
    process.exitCode = 1;
  }
}

for (const team of teams) {
  try {
    await backupTeam(...team);
  } catch (err) {
    // Die übrigen Teams trotzdem sichern, den Fehler aber melden.
    console.error(`Backup für Team ${team[0]} fehlgeschlagen:`, err);
    process.exitCode = 1;
  }
}
