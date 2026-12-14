import { canonicalizeLoginIdentifier } from './authIdentifiers.ts';

type LoginRow = Record<string, unknown>;

type LoginDatabase = {
  prepare(sql: string): {
    all(...params: unknown[]): LoginRow[];
  };
};

function hasCanonicalValue(row: LoginRow, field: 'username' | 'name', canonicalIdentifier: string): boolean {
  const value = row[field];
  return typeof value === 'string' && canonicalizeLoginIdentifier(value) === canonicalIdentifier;
}

function onlyMatch(matches: LoginRow[]): LoginRow | undefined {
  return matches.length === 1 ? matches[0] : undefined;
}

/** Prüft, ob eine Tabelle alle genannten Spalten besitzt (für den Fallback auf nicht-migrierte Test-Schemas). */
function tableHasColumns(db: LoginDatabase, table: string, cols: string[]): boolean {
  const info = db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as { name: string }[];
  const present = new Set(info.map((row) => row.name));
  return cols.every((col) => present.has(col));
}

export function findAdminForLogin(db: LoginDatabase, identifier: string): LoginRow | undefined {
  const canonicalIdentifier = canonicalizeLoginIdentifier(identifier);
  const matches = db.prepare('SELECT * FROM admin_users ORDER BY id ASC').all()
    .filter((row) => hasCanonicalValue(row, 'username', canonicalIdentifier));
  return onlyMatch(matches);
}

/**
 * Findet eine Person anhand des Login-Identifiers (Benutzername oder
 * Anzeigename). Benutzernamen haben Vorrang.
 *
 * Der Lookup läuft über die indizierten Spalten `username_key` / `name_key`
 * (siehe Migration in `src/db/index.ts`) — statt eines O(N) Full-Scans mit
 * AES-Decrypt jeder `person.email`-Zeile. Deshalb wird hier nicht `SELECT *`
 * mit Decrypt-Wrapper benötigt; die zurückgegebenen Zeilen enthalten alle
 * Spalten, die die Aufrufer nutzen (id, name, username, password_hash,
 * locked_until, failed_login_attempts).
 */
export function findPersonForLogin(db: LoginDatabase, identifier: string): LoginRow | undefined {
  const canonicalIdentifier = canonicalizeLoginIdentifier(identifier);
  if (!canonicalIdentifier) return undefined;

  const useKeys = tableHasColumns(db, 'persons', ['username_key', 'name_key']);

  // Expliziter Benutzername hat Vorrang.
  if (useKeys) {
    const usernameMatches = db
      .prepare("SELECT * FROM persons WHERE username_key = ? ORDER BY id ASC")
      .all(canonicalIdentifier);
    if (usernameMatches.length > 0) return onlyMatch(usernameMatches);

    // Rückwärtskompatibler Anzeigename-Fallback — indiziert via name_key.
    return onlyMatch(
      db.prepare("SELECT * FROM persons WHERE name_key = ? ORDER BY id ASC").all(canonicalIdentifier),
    );
  }

  // Fallback für Schemas ohne Login-Schlüssel-Spalten (z. B. nicht-migrierte Test-DBs).
  const people = db.prepare('SELECT * FROM persons ORDER BY id ASC').all();
  const usernameMatches = people.filter((row) => hasCanonicalValue(row, 'username', canonicalIdentifier));
  if (usernameMatches.length > 0) return onlyMatch(usernameMatches);
  return onlyMatch(people.filter((row) => hasCanonicalValue(row, 'name', canonicalIdentifier)));
}

export function isAdminLoginIdentifierAvailable(db: LoginDatabase, identifier: string, excludeId?: number): boolean {
  const canonicalIdentifier = canonicalizeLoginIdentifier(identifier);
  if (!canonicalIdentifier) return false;
  return !db.prepare('SELECT id, username FROM admin_users').all().some((row) =>
    Number(row.id) !== excludeId && hasCanonicalValue(row, 'username', canonicalIdentifier)
  );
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
