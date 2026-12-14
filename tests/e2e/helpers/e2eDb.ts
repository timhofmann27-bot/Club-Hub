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
