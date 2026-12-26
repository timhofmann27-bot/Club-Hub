import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import { DEFAULT_TEAM_ID, teamDir, type TeamId } from './teams.ts';

/**
 * Konten: `data/accounts.db` gilt für alle Teams und weiß, wer sich womit
 * anmeldet und zu welchem Team er gehört. Alles andere liegt beim Team.
 * Ob jemand Admin ist, steht im Team (`admin_users`), nicht hier.
 * Plan: docs/PLAN_TEAMS.md, Tests: tests/accounts.test.ts
 */
const FILE = path.join(teamDir(DEFAULT_TEAM_ID), 'accounts.db');
let open: Database.Database | null = null;

export function getAccountsDb(): Database.Database {
  if (open?.open) return open;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const db = new Database(FILE);
  try {
    try { fs.chmodSync(FILE, 0o600); } catch (e) { console.warn('[Konten] Dateirechte nicht gesetzt:', e); }
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    initAccountsSchema(db);
  } catch (err) {
    db.close();
    throw err;
  }
  open = db;
  return db;
}

function initAccountsSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      username_key TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      -- Zweites Passwort aus der Zeit getrennter Konten für Mitglied und
      -- Verwaltung. Gilt weiter, bis das Passwort geändert wird.
      former_password_hash TEXT,
      google_id TEXT UNIQUE,
      google_email TEXT,
      totp_secret TEXT,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      -- Unix-Sekunden: ältere Sitzungen gelten nicht mehr (Passwortwechsel).
      sessions_valid_from INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    -- Weitere Namen, die beim Anmelden gelten (Anzeigename, früherer Mitgliedsname).
    CREATE TABLE IF NOT EXISTS account_aliases (
      login_key TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS memberships (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (account_id, team_id),
      UNIQUE (team_id, person_id)
    );
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports TEXT,
      label TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_passkeys_account ON passkeys(account_id);
    CREATE TABLE IF NOT EXISTS passkey_challenges (
      challenge TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS revoked_sessions (
      token_hash TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL,
      username TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'superseded', 'used', 'expired')),
      code_hash TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      requested_at TEXT NOT NULL,
      approved_at TEXT,
      expires_at TEXT,
      completed_at TEXT,
      reviewed_by_admin_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_reset_account ON password_reset_requests(account_id, status);
    -- Anmeldungen, die zu keinem Team gehören (unbekannter Name, Konto ohne Team).
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_type TEXT,
      user_id INTEGER,
      action TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    -- Beitritt, der auf die Freigabe durch einen Admin wartet.
    CREATE TABLE IF NOT EXISTS join_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      -- Vorhandenes Mitgliedsprofil ohne Konto, das bei der Freigabe verbunden wird.
      person_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rejected')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (account_id, team_id)
    );
  `);
  try {
    // Name fürs erste Team; danach zählt der Anzeigename im jeweiligen Team.
    db.exec('ALTER TABLE accounts ADD COLUMN display_name TEXT');
  } catch (e: any) {
    if (!e.message.includes('duplicate column name')) throw e;
  }
}

/** Ist der Name als Anmeldename frei – über alle Teams hinweg? */
export function isLoginNameFree(name: string, exceptAccountId?: number): boolean {
  const key = canonicalizeLoginIdentifier(name);
  if (!key) return false;
  const rows = getAccountsDb().prepare(`
    SELECT id FROM accounts WHERE username_key = ?
    UNION SELECT account_id FROM account_aliases WHERE login_key = ?
  `).all(key, key) as { id: number }[];
  return rows.every((row) => row.id === exceptAccountId);
}

interface LoginSource {
  kind: 'admin' | 'person';
  id: number;
  username: string | null;
  password_hash: string | null;
  totp_secret?: string | null;
  failed_login_attempts: number | null;
  locked_until: string | null;
}

/**
 * Legt für jede Person mit Zugangsdaten ein Konto an, die noch keines hat.
 * Läuft beim Öffnen des ersten Teams – nur dort gibt es Zugänge aus der Zeit vor
 * den Konten. Mehrfaches Ausführen ändert nichts. Eine Person mit Admin-Eintrag bekommt EIN Konto:
 * Anmeldename, Passwort und 2FA der Verwaltung gelten, das bisherige
 * Mitglieds-Passwort und der Mitgliedsname bleiben zusätzlich gültig.
 */
export function importTeamAccounts(team: Database.Database, teamId: TeamId): number {
  const db = getAccountsDb();
  return db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO teams (id) VALUES (?)').run(teamId);
    const known = new Set((db.prepare('SELECT person_id FROM memberships WHERE team_id = ?').all(teamId) as { person_id: number }[])
      .map((m) => m.person_id));
    const people = (team.prepare(`
      SELECT p.id, p.name, p.username, p.password_hash, p.google_id, p.google_email, p.failed_login_attempts, p.locked_until
      FROM persons p
      WHERE p.deleted_at IS NULL AND (p.password_hash IS NOT NULL OR p.google_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM admin_users a WHERE a.person_id = p.id))
      ORDER BY EXISTS (SELECT 1 FROM admin_users a WHERE a.person_id = p.id) DESC, p.id
    `).all() as any[]).filter((p) => !known.has(p.id));
    if (people.length === 0) {
      markAccounts(team, teamId);
      return 0;
    }

    // Abgemeldete Sitzungen der alten Version bleiben abgemeldet.
    const revoke = db.prepare('INSERT OR IGNORE INTO revoked_sessions (token_hash, expires_at) VALUES (?, ?)');
    for (const t of team.prepare('SELECT token_hash, expires_at FROM token_blacklist').all() as any[]) revoke.run(t.token_hash, t.expires_at);

    const created = people.map((person) => createAccountFor(db, team, teamId, person));
    // Erst wenn alle Anmeldenamen vergeben sind: Man konnte sich bisher auch mit
    // dem Anzeigenamen anmelden, solange er eindeutig war.
    const addAlias = db.prepare('INSERT INTO account_aliases (login_key, account_id) VALUES (?, ?)');
    for (const { accountId, keys } of created) {
      for (const key of keys) {
        if (isLoginNameFree(key) && created.every((c) => c.accountId === accountId || !c.keys.has(key))) addAlias.run(key, accountId);
      }
    }
    markAccounts(team, teamId);
    return people.length;
  })();
}

/** Beim Öffnen jedes Teams: `persons.has_account` nach den Mitgliedschaften richten. */
export function markAccounts(team: Database.Database, teamId: TeamId): void {
  const ids = getAccountsDb().prepare('SELECT person_id FROM memberships WHERE team_id = ?').pluck().all(teamId);
  team.prepare('UPDATE persons SET has_account = id IN (SELECT value FROM json_each(?)) WHERE has_account != (id IN (SELECT value FROM json_each(?)))')
    .run(JSON.stringify(ids), JSON.stringify(ids));
}

function createAccountFor(db: Database.Database, team: Database.Database, teamId: TeamId, person: any): { accountId: number; keys: Set<string> } {
  const admins = (team.prepare('SELECT * FROM admin_users WHERE person_id = ? ORDER BY id').all(person.id) as any[])
    .map((a): LoginSource => ({ ...a, kind: 'admin' }));
  const sources: LoginSource[] = [...admins, { ...person, kind: 'person' }];
  const hashes = sources.map((s) => s.password_hash).filter((h): h is string => !!h);
  const names = [...sources.map((s) => s.username), person.name].filter((n): n is string => !!n && !!canonicalizeLoginIdentifier(n));

  const username = names.find((n) => isLoginNameFree(n)) ?? freeVariant(names[0] ?? 'mitglied');
  if (username !== names[0]) {
    console.warn(`[Konten] Team ${teamId}, Person ${person.id}: Anmeldename war vergeben, neuer Name wurde vergeben.`);
    team.prepare("INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Anmeldename geändert', ?, '/persons')")
      .run(`Der bisherige Anmeldename von ${person.name} war schon vergeben. Neuer Anmeldename: ${username}`);
  }

  const accountId = Number(db.prepare(`
    INSERT INTO accounts (username, username_key, password_hash, former_password_hash, google_id, google_email, totp_secret, failed_login_attempts, locked_until)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    username, canonicalizeLoginIdentifier(username), hashes[0] ?? null, hashes[1] ?? null,
    person.google_id, person.google_email, sources.find((s) => s.totp_secret)?.totp_secret ?? null,
    Math.max(...sources.map((s) => s.failed_login_attempts ?? 0)),
    sources.map((s) => s.locked_until).filter(Boolean).sort().at(-1) ?? null,
  ).lastInsertRowid);
  db.prepare('INSERT INTO memberships (account_id, team_id, person_id) VALUES (?, ?, ?)').run(accountId, teamId, person.id);

  const addPasskey = db.prepare(`
    INSERT OR IGNORE INTO passkeys (id, account_id, public_key, counter, transports, label, created_at, last_used_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const s of sources) {
    for (const c of team.prepare('SELECT * FROM webauthn_credentials WHERE user_type = ? AND user_id = ?').all(s.kind, s.id) as any[]) {
      addPasskey.run(c.id, accountId, c.public_key, c.counter, c.transports, c.label, c.created_at, c.last_used_at);
    }
  }
  return { accountId, keys: new Set(names.map(canonicalizeLoginIdentifier)) };
}

function freeVariant(name: string): string {
  for (let n = 2; ; n++) if (isLoginNameFree(`${name}-${n}`)) return `${name}-${n}`;
}
