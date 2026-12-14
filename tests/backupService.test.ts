process.env.ADMIN_PASSWORD ||= 'test-admin-password';
process.env.JWT_SECRET ||= '0123456789012345678901234567890123456789012345678901234567890123';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import Database from 'better-sqlite3';
import {
  createDatabaseBackup,
  listDatabaseBackups,
  cleanOldBackups,
} from '../src/services/backupService.ts';

test('backupService: erstellt ein atomares Backup und listet es auf', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-backup-test-'));
  const dbPath = path.join(tmpDir, 'source.db');
  const backupDir = path.join(tmpDir, 'backups');

  const testDb = new Database(dbPath);
  testDb.exec('CREATE TABLE test_data (id INTEGER PRIMARY KEY, value TEXT);');
  testDb.prepare('INSERT INTO test_data (value) VALUES (?)').run('Eintrag A');

  try {
    const result = await createDatabaseBackup(testDb as any, backupDir);
    assert.ok(result.filename.startsWith('data-'));
    assert.ok(result.filename.endsWith('.db'));
    assert.ok(result.size > 0);

    const list = listDatabaseBackups(backupDir);
    assert.equal(list.length, 1);
    assert.equal(list[0].filename, result.filename);
    assert.equal(list[0].size, result.size);

    // Verify backup is valid SQLite database
    const backupDb = new Database(path.join(backupDir, result.filename));
    const row = backupDb.prepare('SELECT value FROM test_data WHERE id = 1').get() as any;
    assert.equal(row.value, 'Eintrag A');
    backupDb.close();
  } finally {
    testDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('backupService: cleanOldBackups behält maximal die angegebene Anzahl Backups', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-retention-test-'));
  try {
    // Erstelle 5 Dummy-Backups mit zeitlicher Staffelung
    for (let i = 1; i <= 5; i++) {
      const filename = `data-2026-08-0${i}.db`;
      const p = path.join(tmpDir, filename);
      fs.writeFileSync(p, `backup content ${i}`);
      // Timestamp manipulieren
      const time = new Date(2026, 7, i).getTime() / 1000;
      fs.utimesSync(p, time, time);
    }

    assert.equal(listDatabaseBackups(tmpDir).length, 5);

    // Behalte nur die 2 neuesten
    cleanOldBackups(tmpDir, 2);

    const remaining = listDatabaseBackups(tmpDir);
    assert.equal(remaining.length, 2);
    assert.equal(remaining[0].filename, 'data-2026-08-05.db');
    assert.equal(remaining[1].filename, 'data-2026-08-04.db');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
