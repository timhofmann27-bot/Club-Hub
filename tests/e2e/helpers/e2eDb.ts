import path from 'path';
import { canonicalizeLoginIdentifier } from '../../../src/lib/authIdentifiers.ts';

/** Die DB des laufenden Dev-Servers (npm run dev, Port 8080). */
export const DB_PATH = path.resolve(__dirname, '../../../data/data.db');

/**
 * Öffnet data/data.db als zweite Verbindung neben dem Dev-Server.
 *
 * - Lazy-Import: Playwright kompiliert die Specs als ESM, `require` gibt es dort nicht.
 * - `canonical_login` registrieren: Die persons-Trigger (src/db/index.ts) rufen
 *   diese SQL-Funktion auf, die nur die App auf ihrer eigenen Verbindung anlegt.
 *   Ohne sie scheitert jedes INSERT INTO persons bzw. jede Namensänderung mit
 *   „no such function: canonical_login“.
 *
 * Aufrufer schließen die Verbindung selbst (`db.close()`).
 */
export async function openTestDb(): Promise<any> {
  const Database = (await import('better-sqlite3')).default as any;
  const db = new Database(DB_PATH);
  db.function(
    'canonical_login',
    { deterministic: true },
    (value: string | null) => (value == null ? null : canonicalizeLoginIdentifier(value)),
  );
  return db;
}

/**
 * Konto zu einem direkt angelegten Mitglied. Ohne Konto gilt keine Sitzung;
 * die App legt Konten sonst beim Start bzw. bei der Registrierung an.
 */
export async function addTestAccount(personId: number, username: string): Promise<void> {
  await withAccounts((db) => {
    const { lastInsertRowid } = db.prepare('INSERT INTO accounts (username, username_key) VALUES (?, ?)')
      .run(username, canonicalizeLoginIdentifier(username));
    db.prepare("INSERT INTO memberships (account_id, team_id, person_id) VALUES (?, '1', ?)").run(lastInsertRowid, personId);
  });
}

export async function removeTestAccount(personId: number): Promise<void> {
  await withAccounts((db) => db.prepare("DELETE FROM accounts WHERE id = (SELECT account_id FROM memberships WHERE team_id = '1' AND person_id = ?)").run(personId));
}

async function withAccounts(fn: (db: any) => void): Promise<void> {
  const Database = (await import('better-sqlite3')).default as any;
  const db = new Database(path.join(path.dirname(DB_PATH), 'accounts.db'), { fileMustExist: true });
  try {
    db.pragma('foreign_keys = ON');
    fn(db);
  } finally {
    db.close();
  }
}
