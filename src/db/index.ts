import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { canonicalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import { importTeamAccounts, markAccounts } from './accounts.ts';
import { initSchema } from './schema.ts';
import { assertTeamId, currentTeamId, DEFAULT_TEAM_ID, listTeamIds, teamDir, type TeamId } from './teams.ts';

// --- DATABASE COLUMN ENVELOPE ENCRYPTION ---
// SECURITY: NEVER fall back to a hardcoded key. If DB_ENCRYPTION_KEY is not
// set, we generate a session-random one and refuse to start in production.
// Reasoning: the previous fallback ('default-secure-...') was in the public
// repo for 3 days, which means any attacker with repo access + DB access
// could decrypt everything. Better to crash loud than to silently leak.
const DB_ENCRYPTION_KEY = process.env.DB_ENCRYPTION_KEY || (() => {
  if (process.env.NODE_ENV === 'production' && !process.env.CLUB_HUB_ALLOW_DEV_KEY) {
    console.error('[DB] FATAL: DB_ENCRYPTION_KEY is not set in production. Refusing to start.');
    console.error('[DB] Set DB_ENCRYPTION_KEY in .env (32+ random hex chars).');
    console.error('[DB] To start anyway in dev mode, set CLUB_HUB_ALLOW_DEV_KEY=1');
    process.exit(1);
  }
  console.warn('[DB] DB_ENCRYPTION_KEY not set — using ephemeral session-random key. ' +
    'ENCRYPTED COLUMNS WILL BE UNREADABLE AFTER RESTART. ' +
    'This is allowed in dev only. Set DB_ENCRYPTION_KEY in .env.');
  return crypto.randomBytes(32).toString('hex');
})();
const ENCRYPTION_KEY = crypto.createHash('sha256').update(DB_ENCRYPTION_KEY).digest();

// Legacy / previous keys used for read-only fallback. New writes always use
// the current key. Set DB_ENCRYPTION_KEYS=key1,key2,... in .env to add a chain.
// SECURITY: deliberately NOT hardcoding the old 'default-secure-...' key here.
// That key was public on GitHub for 3 days, so any attacker could trivially
// decrypt legacy rows. Operators who want to keep legacy data readable must
// explicitly set DB_ENCRYPTION_KEYS in their .env. This means data written
// under the public key will be unreadable (the right outcome — re-encrypt
// with the new key via scripts/reencrypt-legacy.js after restoring from
// backup if you still have a copy of the original plain values).
const LEGACY_KEYS = process.env.DB_ENCRYPTION_KEYS
  ? process.env.DB_ENCRYPTION_KEYS.split(',').map(k => k.trim()).filter(Boolean)
  : [];
const LEGACY_KEY_BUFFERS = LEGACY_KEYS
  .filter(k => k !== DB_ENCRYPTION_KEY)
  .map(k => crypto.createHash('sha256').update(k).digest());

export function encrypt(text: string | null | undefined): string {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

function tryDecryptWith(text: string, iv: Buffer, authTag: Buffer, key: Buffer): string | null {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const parts = text.split(':');
    let decrypted = decipher.update(parts[2], 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    return null;
  }
}

export function decrypt(text: string | null | undefined): string {
  if (!text) return '';
  const parts = text.split(':');
  if (parts.length !== 3) {
    return text;
  }
  const [ivHex, authTagHex, encryptedTextHex] = parts;
  if (ivHex.length !== 24 || authTagHex.length !== 32) {
    return text;
  }
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  // 1) Current key
  const primary = tryDecryptWith(text, iv, authTag, ENCRYPTION_KEY);
  if (primary !== null) return primary;

  // 2) Legacy keys (read-only fallback). Only reached when the current key
  // doesn't match — means the row was encrypted with an older key. This is
  // the path that keeps 3.-4. Juni comments readable.
  for (const legacy of LEGACY_KEY_BUFFERS) {
    const got = tryDecryptWith(text, iv, authTag, legacy);
    if (got !== null) {
      // Quiet hint for ops — too loud to log on every row, but useful the
      // first time it happens per process.
      if (!(decrypt as any)._warnedLegacy) {
        console.warn(`[DB] decrypt() fell back to a legacy key for an encrypted column. ` +
          `Consider re-encrypting legacy rows with the current key (see ` +
          `scripts/reencrypt-legacy.js).`);
        (decrypt as any)._warnedLegacy = true;
      }
      return got;
    }
  }

  // 3) Nothing matched. Return raw text so callers see SOMETHING; admin UI
  // can detect by the format `ivHex.length === 24` and render a clear
  // "🔒 Verschlüsselt mit unbekanntem Schlüssel" placeholder.
  return text;
}

const open = new Map<TeamId, Database.Database>();

/** Datenbank eines Teams; beim ersten Zugriff geöffnet und migriert. Legt nie ein Team an. */
export function getTeamDb(id: TeamId): Database.Database {
  const existing = open.get(assertTeamId(id));
  if (existing?.open) return existing;
  // Sonst entstünde ein gelöschtes Team durch eine späte Anfrage leer neu.
  if (id !== DEFAULT_TEAM_ID && !fs.existsSync(path.join(teamDir(id), 'data.db'))) throw new Error('Team nicht gefunden');
  const database = openTeamDatabase(id);
  open.set(id, database);
  return database;
}

/** Legt Ordner und leere Datenbank für ein neues Team an. */
export function createTeamDb(id: TeamId): Database.Database {
  if (id === DEFAULT_TEAM_ID || fs.existsSync(teamDir(id))) throw new Error('Team gibt es schon');
  const database = openTeamDatabase(id);
  open.set(id, database);
  return database;
}

export function closeTeamDb(id: TeamId): void {
  open.get(id)?.close();
  open.delete(id);
}

/**
 * Sucht das Team zu einem zufälligen Schlüssel (Einladungs-Code, Kalender-Abo,
 * Gast-Link). `sql` prüft genau einen Wert.
 */
export function findTeamWith(sql: string, value: string): TeamId | null {
  // ponytail: fragt jedes Team; ab einigen hundert Teams Index in accounts.db anlegen.
  return listTeamIds().find((id) => {
    try {
      return !!getTeamDb(id).prepare(sql).get(value);
    } catch (err) {
      console.error(`[DB] Team ${id} nicht lesbar:`, err);
      return false;
    }
  }) ?? null;
}

export const teamName = (id: TeamId): string | null =>
  (getTeamDb(id).prepare("SELECT value FROM system_settings WHERE key = 'team_name'").pluck().get() as string | undefined)?.trim() || null;

/** Beim Serverstart: Migrationen laufen, bevor die erste Anfrage kommt. */
export function openAllTeams(): void {
  for (const id of listTeamIds()) {
    try {
      getTeamDb(id);
    } catch (err) {
      if (id === DEFAULT_TEAM_ID) throw err;
      console.error(`[DB] Team ${id} konnte nicht geöffnet werden:`, err);
    }
  }
}

/**
 * Datenbank des aktuellen Teams. Zeigt immer auf das Team der laufenden
 * Anfrage und wirft ohne Team-Kontext (siehe teams.ts). Ergebnisse von
 * `db.prepare()` deshalb nie auf Modulebene zwischenspeichern.
 */
export const db = new Proxy({} as Database.Database, {
  get(_target, property) {
    const database = getTeamDb(currentTeamId());
    const value = Reflect.get(database, property, database);
    return typeof value === 'function' ? value.bind(database) : value;
  },
  set() {
    return false;
  },
});

function openTeamDatabase(id: TeamId): Database.Database {
  const dir = teamDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'data.db');
  const db = new Database(dbPath);

  // Set restrictive permissions on database directory and files
  try {
    fs.chmodSync(dir, 0o700);
    fs.chmodSync(dbPath, 0o600);
  } catch (e) {
    console.warn('Could not set restrictive permissions on database files:', e);
  }

  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Canonical-Login-Key als SQL-Funktion, damit Trigger + Indizes dieselbe
    // Normalisierung (NFKC + toLocaleLowerCase('und')) anwenden wie die JS-Seite.
    db.function(
      'canonical_login',
      { deterministic: true },
      (value: string | null): string | null => (value == null ? null : canonicalizeLoginIdentifier(value)),
    );

    decryptOnRead(db);
    initSchema(db, { seedAdmin: id === DEFAULT_TEAM_ID });
    if (id === DEFAULT_TEAM_ID) importTeamAccounts(db, id);
    else markAccounts(db, id);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function decryptOnRead(db: Database.Database): void {
  // Wrap db.prepare to transparently decrypt 'email', 'notes', 'comment', and 'reason' columns on retrieve
  const originalPrepare = db.prepare;
  db.prepare = function (this: any, sql: string) {
    const stmt = originalPrepare.call(this, sql);
    const originalGet = stmt.get;
    const originalAll = stmt.all;

    stmt.get = function (this: any, ...stmtArgs: any[]) {
      const result = originalGet.apply(this, stmtArgs);
      if (result && typeof result === 'object') {
        const res = result as any;
        if (typeof res.email === 'string') res.email = decrypt(res.email);
        if (typeof res.notes === 'string') res.notes = decrypt(res.notes);
        if (typeof res.comment === 'string') res.comment = decrypt(res.comment);
        if (typeof res.reason === 'string') res.reason = decrypt(res.reason);
      }
      return result;
    };

    stmt.all = function (this: any, ...stmtArgs: any[]) {
      const results = originalAll.apply(this, stmtArgs);
      if (Array.isArray(results)) {
        for (const result of results) {
          if (result && typeof result === 'object') {
            const res = result as any;
            if (typeof res.email === 'string') res.email = decrypt(res.email);
            if (typeof res.notes === 'string') res.notes = decrypt(res.notes);
            if (typeof res.comment === 'string') res.comment = decrypt(res.comment);
            if (typeof res.reason === 'string') res.reason = decrypt(res.reason);
          }
        }
      }
      return results;
    };

    return stmt;
  } as any;
}
