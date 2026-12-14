import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';

const DEFAULT_BACKUP_DIR = path.join(process.cwd(), 'backups');
const MAX_BACKUPS = 10;

export interface BackupInfo {
  filename: string;
  size: number;
  createdAt: string;
}

/**
 * Erstellt ein atomares, konsistentes SQLite-Backup unter Berücksichtigung des WAL-Modus.
 * Nutzt `db.backup()`, um WAL-Puffer sicher ohne Sperrung in die Zieldatei zu flushen.
 */
export async function createDatabaseBackup(
  database?: Database.Database,
  backupDir = DEFAULT_BACKUP_DIR
): Promise<{ filename: string; size: number }> {
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const targetDb = database ?? (await import('../db/index.ts')).db;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `data-${timestamp}.db`;
  const backupPath = path.join(backupDir, filename);

  if (typeof (targetDb as any).backup === 'function') {
    await (targetDb as any).backup(backupPath);
  } else {
    targetDb.prepare('VACUUM INTO ?').run(backupPath);
  }

  const stat = fs.statSync(backupPath);
  cleanOldBackups(backupDir, MAX_BACKUPS);

  return {
    filename,
    size: stat.size,
  };
}

export function listDatabaseBackups(backupDir = DEFAULT_BACKUP_DIR): BackupInfo[] {
  if (!fs.existsSync(backupDir)) {
    return [];
  }

  return fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('data-') && f.endsWith('.db'))
    .map((filename) => {
      const p = path.join(backupDir, filename);
      const stat = fs.statSync(p);
      return {
        filename,
        size: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function cleanOldBackups(backupDir = DEFAULT_BACKUP_DIR, max = MAX_BACKUPS): void {
  if (!fs.existsSync(backupDir)) return;

  const backups = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('data-') && f.endsWith('.db'))
    .map((f) => ({ name: f, time: fs.statSync(path.join(backupDir, f)).mtime.getTime() }))
    .sort((a, b) => b.time - a.time);

  for (let i = max; i < backups.length; i++) {
    try {
      fs.unlinkSync(path.join(backupDir, backups[i].name));
    } catch {
      // Ignorieren falls bereits entfernt
    }
  }
}
