import { canonicalizeLoginIdentifier } from './authIdentifiers.ts';

type LoginRow = Record<string, unknown>;

type LoginDatabase = {
  prepare(sql: string): {
    all(...params: unknown[]): LoginRow[];
  };
};

/** Prüft, ob eine Tabelle alle genannten Spalten besitzt (für den Fallback auf nicht-migrierte Test-Schemas). */
function tableHasColumns(db: LoginDatabase, table: string, cols: string[]): boolean {
  const info = db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as { name: string }[];
  const present = new Set(info.map((row) => row.name));
  return cols.every((col) => present.has(col));
}

/**
 * Prüft, ob ein Login-Identifier für Personen bereits vergeben ist.
 * Nutzt die indizierten `username_key`/`name_key`-Spalten statt eines
 * Full-Scans über alle Personen.
 */
export function isPersonLoginIdentifierAvailable(db: LoginDatabase, identifier: string, excludeId?: number): boolean {
  const canonicalIdentifier = canonicalizeLoginIdentifier(identifier);
  if (!canonicalIdentifier) return false;

  if (tableHasColumns(db, 'persons', ['username_key', 'name_key'])) {
    const matches = db
      .prepare('SELECT id FROM persons WHERE username_key = ? OR name_key = ?')
      .all(canonicalIdentifier, canonicalIdentifier) as { id: number }[];
    return !matches.some((row) => Number(row.id) !== excludeId);
  }

  // Fallback für Schemas ohne Login-Schlüssel-Spalten.
  return !db.prepare('SELECT id, username, name FROM persons').all().some((row) =>
    Number(row.id) !== excludeId && (
      canonicalizeLoginIdentifier(row.username as string) === canonicalIdentifier ||
      canonicalizeLoginIdentifier(row.name as string) === canonicalIdentifier
    )
  );
}
