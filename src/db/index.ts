import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import bcrypt from '../api/bcryptCompat.ts';
import crypto from 'crypto';
import { DEFAULT_SHOP_ITEMS, getShopEffectValue } from '../lib/shopCatalog.ts';
import { canonicalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import { parseEuroPenaltyText } from '../lib/penaltyCatalog.ts';

const dataDir = path.join(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'data.db');
export const db = new Database(dbPath);

// Set restrictive permissions on database directory and files
try {
  fs.chmodSync(dataDir, 0o700);
  fs.chmodSync(dbPath, 0o600);
} catch (e) {
  console.warn('Could not set restrictive permissions on database files:', e);
}

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Canonical-Login-Key als SQL-Funktion, damit Trigger + Indizes dieselbe
// Normalisierung (NFKC + toLocaleLowerCase('und')) anwenden wie die JS-Seite.
db.function(
  'canonical_login',
  { deterministic: true },
  (value: string | null): string | null => (value == null ? null : canonicalizeLoginIdentifier(value)),
);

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

// Initialize database schema
db.exec(`
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    person_id INTEGER,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS persons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT UNIQUE,
    email TEXT UNIQUE,
    password_hash TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    date TEXT NOT NULL,
    location TEXT NOT NULL,
    meeting_point TEXT,
    response_deadline TEXT,
    type TEXT DEFAULT 'event', -- 'wanderung', 'sport', 'demo', 'spontan'
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS invitees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    person_id INTEGER,
    name_snapshot TEXT NOT NULL,
    token TEXT UNIQUE NOT NULL,
    status TEXT DEFAULT 'pending', -- 'pending', 'yes', 'no', 'maybe'
    comment TEXT,
    guests_count INTEGER DEFAULT 0,
    responded_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE SET NULL,
    UNIQUE(event_id, person_id)
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_type TEXT NOT NULL,
    user_id INTEGER,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    link TEXT,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS event_invitation_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    message TEXT NOT NULL,
    scheduled_at DATETIME,
    sent_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS registration_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT,
    status TEXT DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
    code TEXT UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS checklists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    item_name TEXT NOT NULL,
    notes TEXT,
    quantity INTEGER DEFAULT 1,
    claimer_person_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (claimer_person_id) REFERENCES persons(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS event_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    person_id INTEGER,
    is_admin INTEGER DEFAULT 0,
    message TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    is_closed INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS poll_options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id INTEGER NOT NULL,
    option_text TEXT NOT NULL,
    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS poll_responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    option_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
    UNIQUE(option_id, person_id)
  );

  CREATE TABLE IF NOT EXISTS member_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    color TEXT DEFAULT '#3b82f6',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS person_group_memberships (
    person_id INTEGER NOT NULL,
    group_id INTEGER NOT NULL,
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (person_id, group_id),
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
    FOREIGN KEY (group_id) REFERENCES member_groups(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS strikes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL,
    given_by_admin_id INTEGER,
    reason TEXT NOT NULL,
    points INTEGER DEFAULT 1,
    event_id INTEGER,
    status TEXT DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
    FOREIGN KEY (given_by_admin_id) REFERENCES admin_users(id) ON DELETE SET NULL,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL
  );
`);

// Password reset approvals are bound to an exact account/table, never to a
// display name. Only a SHA-256 digest of the one-time approval code is stored.
db.exec(`
  CREATE TABLE IF NOT EXISTS password_reset_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mode TEXT NOT NULL CHECK (mode IN ('admin', 'member')),
    account_id INTEGER NOT NULL,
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
  CREATE INDEX IF NOT EXISTS idx_password_reset_account ON password_reset_requests(mode, account_id, status);
  CREATE INDEX IF NOT EXISTS idx_password_reset_pending ON password_reset_requests(status, requested_at DESC);
`);

// Add person_id to admin_users if it doesn't exist (migration)
try {
  db.exec('ALTER TABLE admin_users ADD COLUMN person_id INTEGER');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding person_id column to admin_users:', e);
  }
}

// Add Account Lock columns (migration)
const tablesToSecure = ['admin_users', 'persons'];
for (const table of tablesToSecure) {
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN failed_login_attempts INTEGER DEFAULT 0`); } catch (e: any) {}
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN locked_until DATETIME`); } catch (e: any) {}
}

// Add meeting_point column if it doesn't exist (migration)
try {
  db.exec('ALTER TABLE events ADD COLUMN meeting_point TEXT');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding meeting_point column:', e);
  }
}

// Add is_archived column if it doesn't exist (migration)
try {
  db.exec('ALTER TABLE events ADD COLUMN is_archived INTEGER DEFAULT 0');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding is_archived column:', e);
  }
}

// Add username column if it doesn't exist (migration)
try {
  db.exec('ALTER TABLE persons ADD COLUMN username TEXT UNIQUE');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding username column:', e);
  }
}

// Add avatar_url column to admin_users if it doesn't exist (migration)
try {
  db.exec('ALTER TABLE admin_users ADD COLUMN avatar_url TEXT');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding avatar_url column to admin_users:', e);
  }
}

// Add email and password_hash to persons (migration)
try {
  db.exec('ALTER TABLE persons ADD COLUMN email TEXT UNIQUE');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding email column:', e);
  }
}

try {
  db.exec('ALTER TABLE persons ADD COLUMN password_hash TEXT');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding password_hash column:', e);
  }
}

try {
  db.exec('ALTER TABLE persons ADD COLUMN avatar_url TEXT');
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding avatar_url column:', e);
  }
}

// Add type column if it doesn't exist (migration)
try {
  db.exec("ALTER TABLE events ADD COLUMN type TEXT DEFAULT 'event'");
} catch (e: any) {
  if (!e.message.includes('duplicate column name')) {
    console.error('Error adding type column:', e);
  }
}

// Zugangsanfrage → angelegte Person. Die Spalte fehlte bisher: Das Genehmigen
// legte die Person an, brach dann ab und meldete beim nächsten Versuch
// „bereits vergeben“. Solche halben Freigaben einmalig wieder zuordnen.
try {
  db.exec('ALTER TABLE registration_requests ADD COLUMN person_id INTEGER');
  db.exec(`
    UPDATE registration_requests SET person_id = (
      SELECT p.id FROM persons p
      WHERE p.name = registration_requests.name
        AND p.username = REPLACE(LOWER(registration_requests.name), ' ', '.')
        AND p.password_hash IS NULL
        AND p.created_at >= registration_requests.created_at
      ORDER BY p.id LIMIT 1
    ) WHERE status = 'pending' AND person_id IS NULL
  `);
} catch (e: any) {
  if (!String(e?.message).includes('duplicate column name')) console.error('Error adding registration_requests.person_id:', e);
}

// Add Google OAuth columns (migration)
// SQLite erlaubt kein UNIQUE bei ADD COLUMN – die frühere Fassung
// („google_id TEXT UNIQUE“) schlug deshalb immer still fehl, die Spalte gab es
// nie (Google-Login und Stützpunkt-Einladungen brachen ab). Eindeutigkeit
// jetzt über einen partiellen Index.
try { db.exec('ALTER TABLE persons ADD COLUMN google_id TEXT'); } catch (e: any) {
  if (!String(e?.message).includes('duplicate column name')) console.error('Error adding google_id column:', e);
}
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_persons_google_id ON persons(google_id) WHERE google_id IS NOT NULL'); } catch (e: any) {
  console.error('Error creating google_id index:', e);
}
try { db.exec('ALTER TABLE persons ADD COLUMN google_email TEXT'); } catch (e: any) {}

// Create default admins if not exists
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  console.error('FATAL ERROR: ADMIN_PASSWORD environment variable is required to initialize the database.');
  console.error('Please set the ADMIN_PASSWORD environment variable before starting the server.');
  process.exit(1);
}

const defaultAdmins = [
  { username: process.env.ADMIN_USERNAME || 'admin', password: adminPassword }
];

// Migrations — safe to run on every startup (ADD COLUMN fails silently if column exists)
const migrations = [
  `ALTER TABLE events ADD COLUMN is_archived INTEGER DEFAULT 0`,
  `ALTER TABLE events ADD COLUMN deadline_reminder_sent INTEGER DEFAULT 0`,
  // Serien: 'daily' | 'weekly' | 'monthly' | 'yearly' (NULL = einmalig) + optionales Enddatum
  `ALTER TABLE events ADD COLUMN recurrence_pattern TEXT`,
  `ALTER TABLE events ADD COLUMN recurrence_until TEXT`,
  // iCal-VALARM (C2, erweitert): JSON-Array mit RFC-5545-TRIGGER-Werten,
  // z. B. '["-PT24H","-PT2H"]'. NULL = Standard (24h + 2h) im Builder.
  `ALTER TABLE events ADD COLUMN calendar_alarms TEXT`,
  // RSVP (B2): 25 XP nur für die allererste Antwort vergeben — auch nach
  // Undo (Antwort zurücknehmen) nicht erneut (sonst XP-Farming).
  `ALTER TABLE invitees ADD COLUMN rsvp_xp_awarded INTEGER DEFAULT 0`,
  // Packlisten: Mengenangabe (z. B. 3x Biertischgarnitur)
  `ALTER TABLE checklists ADD COLUMN quantity INTEGER DEFAULT 1`,
  // Login-Schlüssel für indizierten Login-Lookup (ersetzt den O(N)-Full-Scan
  // von SELECT * FROM persons bei jedem Login).
  `ALTER TABLE persons ADD COLUMN username_key TEXT`,
  `ALTER TABLE persons ADD COLUMN name_key TEXT`,
  `CREATE TABLE IF NOT EXISTS board_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    content TEXT,
    author_person_id INTEGER,
    author_name TEXT NOT NULL,
    is_pinned INTEGER DEFAULT 0,
    category TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  // Pinnwand (D1): Admin-Pins bleiben oben + Kategorie (info|sport|demo|orga|sonstiges)
  `ALTER TABLE board_posts ADD COLUMN is_pinned INTEGER DEFAULT 0`,
  `ALTER TABLE board_posts ADD COLUMN category TEXT`,
  `CREATE TABLE IF NOT EXISTS board_poll_options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    label TEXT NOT NULL,
    FOREIGN KEY (post_id) REFERENCES board_posts(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    role TEXT DEFAULT 'member',
    max_uses INTEGER DEFAULT 1,
    used_count INTEGER DEFAULT 0,
    used_by TEXT DEFAULT '[]',
    expires_at DATETIME,
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS board_poll_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    option_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(option_id, person_id),
    FOREIGN KEY (option_id) REFERENCES board_poll_options(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS board_post_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    type TEXT NOT NULL, -- 'like' or 'dislike'
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(post_id, person_id),
    FOREIGN KEY (post_id) REFERENCES board_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS board_post_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    author_name TEXT NOT NULL,
    content TEXT NOT NULL,
    parent_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES board_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  // Kommentar-Threads (D3): 1 Ebene — parent_id NULL = Top-Level,
  // gesetzt = Antwort auf einen Top-Level-Kommentar.
  `ALTER TABLE board_post_comments ADD COLUMN parent_id INTEGER`,
  `ALTER TABLE invitees ADD COLUMN checked_in INTEGER DEFAULT 0`,
  `ALTER TABLE invitees ADD COLUMN checked_in_at TEXT`,
  `CREATE TABLE IF NOT EXISTS date_polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    is_closed INTEGER DEFAULT 0,
    final_event_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS date_poll_options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id INTEGER NOT NULL,
    proposed_date TEXT NOT NULL,
    location TEXT,
    meeting_point TEXT,
    type TEXT DEFAULT 'event',
    FOREIGN KEY (poll_id) REFERENCES date_polls(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS date_poll_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    option_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    vote_status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (option_id) REFERENCES date_poll_options(id) ON DELETE CASCADE,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
    UNIQUE(option_id, person_id)
  )`,
  `ALTER TABLE persons ADD COLUMN coins INTEGER DEFAULT 0`,
  `ALTER TABLE persons ADD COLUMN last_login_reward_date TEXT`,
  `ALTER TABLE persons ADD COLUMN equipped_title TEXT`,
  `ALTER TABLE persons ADD COLUMN equipped_calling_card TEXT`,
  `CREATE TABLE IF NOT EXISTS person_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL,
    item_type TEXT NOT NULL,
    item_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(person_id, item_type, item_id),
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  // Shop-Refactor: quantity (für stapelbare Items wie Boosts),
  // acquired_source (purchase/drop/gift/trade/reward) und Optionales.
  `ALTER TABLE person_purchases ADD COLUMN qty INTEGER NOT NULL DEFAULT 1`,
  `ALTER TABLE person_purchases ADD COLUMN acquired_source TEXT NOT NULL DEFAULT 'purchase' CHECK (acquired_source IN ('purchase', 'drop', 'gift', 'trade', 'reward'))`,
  `ALTER TABLE person_purchases ADD COLUMN gift_from_person_id INTEGER`,
  // is_held_in_inventory: 1 = nur in Sammlung (nicht equipped/aktiv).
  `ALTER TABLE person_purchases ADD COLUMN is_held_in_inventory INTEGER NOT NULL DEFAULT 0 CHECK (is_held_in_inventory IN (0, 1))`,
  // Coin-Historie: jede + / - Bewegung wird hier geloggt für die neue
  // Transaktionen-UI und für Auditing der Coin-Wirtschaft.
  `CREATE TABLE IF NOT EXISTS coin_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('earn_login', 'earn_rsvp', 'earn_checkin', 'earn_xp_milestone', 'spend_purchase', 'spend_box', 'earn_drop', 'earn_gift', 'spend_gift', 'earn_sell', 'spend_trade')),
    ref_item_id TEXT,
    ref_person_id INTEGER,
    balance_after INTEGER NOT NULL,
    note TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_coin_transactions_person_time ON coin_transactions(person_id, created_at DESC)`,
  // Shop-Items: Seltenheit + Trading/Gifting/Recycling-Flags.
  // HINWEIS: Diese ALTERs müssen NACH dem CREATE TABLE shop_items stehen,
  // sonst schlagen sie bei einer frischen DB fehl und das try/catch verschluckt
  // den Fehler — die Spalten fehlen dann quiet in der Tabelle. Duplikate
  // weiter unten sind idempotent und harmlos.
  `ALTER TABLE persons ADD COLUMN xp INTEGER DEFAULT 0`,
  `ALTER TABLE persons ADD COLUMN sync_token TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_persons_sync_token ON persons(sync_token)`,
  `ALTER TABLE admin_users ADD COLUMN totp_secret TEXT`,
  `CREATE TABLE IF NOT EXISTS carpools (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    driver_person_id INTEGER NOT NULL,
    start_location TEXT NOT NULL,
    start_time TEXT NOT NULL,
    max_seats INTEGER NOT NULL,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (driver_person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS carpool_passengers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    carpool_id INTEGER NOT NULL,
    passenger_person_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(carpool_id, passenger_person_id),
    FOREIGN KEY (carpool_id) REFERENCES carpools(id) ON DELETE CASCADE,
    FOREIGN KEY (passenger_person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS webauthn_credentials (
    id TEXT PRIMARY KEY,
    user_type TEXT NOT NULL CHECK(user_type IN ('admin', 'person')),
    user_id INTEGER NOT NULL,
    public_key TEXT NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    transports TEXT,
    label TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_used_at DATETIME,
    UNIQUE(user_type, user_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_user ON webauthn_credentials(user_type, user_id)`,
  `CREATE TABLE IF NOT EXISTS webauthn_challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_type TEXT,
    user_id INTEGER,
    username TEXT,
    challenge TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK(purpose IN ('registration', 'authentication')),
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS event_ratings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
    comment TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(event_id, person_id),
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY(person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS person_achievements_seen (
    person_id INTEGER NOT NULL,
    achievement_id TEXT NOT NULL,
    seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(person_id, achievement_id),
    FOREIGN KEY(person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS event_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    proposed_date TEXT,
    location TEXT,
    type TEXT,
    creator_person_id INTEGER NOT NULL,
    status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(creator_person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS event_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    filename TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY(person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS gear_share (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER,
    title TEXT,
    description TEXT,
    type TEXT,
    status TEXT DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE events ADD COLUMN route_link TEXT`,
  `ALTER TABLE persons ADD COLUMN skill_level TEXT`,
  `ALTER TABLE persons ADD COLUMN bio TEXT`,
  `ALTER TABLE persons ADD COLUMN interests TEXT`,
  `ALTER TABLE carpools ADD COLUMN transport_type TEXT DEFAULT 'car'`,
  `ALTER TABLE carpools ADD COLUMN train_number TEXT`,
  `ALTER TABLE events ADD COLUMN latitude REAL`,
  `ALTER TABLE events ADD COLUMN longitude REAL`,
  // Serien-Ausnahmen (Big-Bet): gezielte Abweichungen für eine bestimmte
  // Instanz einer recurring-Serie — ohne den ganzen Termin zu duplizieren
  // oder die Serie zu verschieben. `kind=cancelled` blendet die Instanz
  // komplett aus, `kind=replaced` zeigt eine alternative `events`-Zeile
  // an genau diesem Datum an. Mehrere Ausnahmen pro Event + Datum sind
  // nicht erlaubt (UNIQUE-Constraint).
  `CREATE TABLE IF NOT EXISTS recurrence_exceptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    exception_date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('cancelled', 'replaced')),
    replacement_event_id INTEGER,
    note TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(event_id, exception_date),
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
    FOREIGN KEY (replacement_event_id) REFERENCES events(id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recurrence_exceptions_event ON recurrence_exceptions(event_id)`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(person_id) REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `ALTER TABLE persons ADD COLUMN equipped_theme TEXT`,
  `ALTER TABLE persons ADD COLUMN shop_goal_item_id TEXT`,
  `ALTER TABLE persons ADD COLUMN equipped_title_item_id TEXT`,
  `ALTER TABLE persons ADD COLUMN equipped_calling_card_item_id TEXT`,
  `ALTER TABLE persons ADD COLUMN equipped_theme_item_id TEXT`,
  // Nicht-stören (DND): bis zu diesem Zeitpunkt werden Push-Benachrichtigungen
  // unterdrückt (Abmahnungen ausgenommen). NULL = keine Stummschaltung.
  `ALTER TABLE persons ADD COLUMN dnd_until TEXT`,
  // Push-Präferenzen pro Kategorie (JSON: {reminders,digest,invitations,board}).
  // NULL = alle aktiviert.
  `ALTER TABLE persons ADD COLUMN push_prefs TEXT`,
  `CREATE TABLE IF NOT EXISTS shop_items (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('title', 'calling_card', 'theme')),
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    cost INTEGER NOT NULL CHECK (cost > 0),
    level_required INTEGER NOT NULL DEFAULT 1 CHECK (level_required > 0),
    template_key TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    admin_only INTEGER NOT NULL DEFAULT 0 CHECK (admin_only IN (0, 1)),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(type, name)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_items_type_name_nocase ON shop_items(type, name COLLATE NOCASE)`,
  `ALTER TABLE shop_items ADD COLUMN admin_only INTEGER NOT NULL DEFAULT 0 CHECK (admin_only IN (0, 1))`,
  // Shop-Refactor Phase 0+1: Seltenheit + Wirtschafts-Flags. Diese
  // ALTERs liegen absichtlich hier (nach CREATE TABLE shop_items) —
  // vorher wurden sie vom try/catch still verschluckt, wenn die Tabelle
  // noch nicht existierte (z. B. frische DB in Tests).
  `ALTER TABLE shop_items ADD COLUMN rarity TEXT NOT NULL DEFAULT 'common' CHECK (rarity IN ('common', 'rare', 'epic', 'legendary'))`,
  `ALTER TABLE shop_items ADD COLUMN resale_value_percent INTEGER NOT NULL DEFAULT 50 CHECK (resale_value_percent BETWEEN 0 AND 100)`,
  `ALTER TABLE shop_items ADD COLUMN is_tradeable INTEGER NOT NULL DEFAULT 1 CHECK (is_tradeable IN (0, 1))`,
  `ALTER TABLE shop_items ADD COLUMN is_giftable INTEGER NOT NULL DEFAULT 1 CHECK (is_giftable IN (0, 1))`,
  `ALTER TABLE events ADD COLUMN auto_strikes_processed INTEGER DEFAULT 0`,
  `ALTER TABLE date_polls ADD COLUMN deadline TEXT`,
  `ALTER TABLE date_polls ADD COLUMN auto_strikes_processed INTEGER DEFAULT 0`,
  // Mystery-Drops (Phase 2): gewichtete Item-Listen für Mystery-Boxen.
  // Eine Zeile = ein mögliches Item in einer Box. Box selbst wird über
  // (source_label, box_cost) gebündelt — der Server wählt aus allen
  // aktiven Drop-Zeilen mit gleichem source_label per Gewichtung aus.
  `CREATE TABLE IF NOT EXISTS shop_drops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 100 CHECK (weight >= 0),
    starts_at TEXT,
    ends_at TEXT,
    max_per_user INTEGER,
    max_total INTEGER,
    current_total INTEGER NOT NULL DEFAULT 0,
    box_cost INTEGER NOT NULL DEFAULT 0 CHECK (box_cost >= 0),
    source_label TEXT NOT NULL DEFAULT 'standard',
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (item_id) REFERENCES shop_items(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shop_drops_source ON shop_drops(source_label, is_active)`,
  // Trade-Anfragen (Phase 3): Member A möchte Item X gegen Item Y von
  // Member B tauschen. Status pending wartet auf Antwort des Ziels.
  `CREATE TABLE IF NOT EXISTS shop_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_person_id INTEGER NOT NULL,
    to_person_id  INTEGER NOT NULL,
    from_item_id  TEXT NOT NULL,
    to_item_id    TEXT NOT NULL,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME,
    FOREIGN KEY (from_person_id) REFERENCES persons(id) ON DELETE CASCADE,
    FOREIGN KEY (to_person_id)   REFERENCES persons(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shop_trades_to_status ON shop_trades(to_person_id, status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_shop_trades_from_status ON shop_trades(from_person_id, status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    user_type TEXT,
    user_id INTEGER,
    action TEXT NOT NULL,
    details TEXT,
    ip_address TEXT
  )`,
  // ── Club-Hub: echte Artikel (Sammelbestellung, Abholung bei Aktionen) ──
  `CREATE TABLE IF NOT EXISTS merch_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    image_file TEXT,
    sizes TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS merch_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    closed_at DATETIME,
    pickup_event_id INTEGER,
    ready_at DATETIME,
    note TEXT,
    FOREIGN KEY (pickup_event_id) REFERENCES events(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS merch_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL,
    batch_id INTEGER,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ordered', 'ready', 'picked_up', 'cancelled')),
    subtotal_cents INTEGER NOT NULL,
    coins_used INTEGER NOT NULL DEFAULT 0,
    discount_cents INTEGER NOT NULL DEFAULT 0,
    total_cents INTEGER NOT NULL,
    paid INTEGER NOT NULL DEFAULT 0,
    paid_at DATETIME,
    picked_up_at DATETIME,
    note TEXT,
    admin_note TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
    FOREIGN KEY (batch_id) REFERENCES merch_batches(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS merch_order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER,
    name_snapshot TEXT NOT NULL,
    size TEXT,
    qty INTEGER NOT NULL CHECK (qty > 0),
    unit_price_cents INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES merch_orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES merch_products(id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_merch_orders_person ON merch_orders(person_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_merch_orders_status ON merch_orders(status, batch_id)`,
  `CREATE INDEX IF NOT EXISTS idx_merch_order_items_order ON merch_order_items(order_id)`,
  // Mehrere Fotos pro Artikel (max. 4); merch_products.image_file spiegelt das Hauptfoto.
  `CREATE TABLE IF NOT EXISTS merch_product_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    file TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES merch_products(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_merch_product_images_product ON merch_product_images(product_id, sort_order)`,
  // Konto gelöscht → Grabstein (src/services/accountDeletion.ts)
  `ALTER TABLE persons ADD COLUMN deleted_at DATETIME`,
  // Einmalige Übernahme: bisheriges Einzelfoto als erstes Bild eintragen
  `INSERT INTO merch_product_images (product_id, file, sort_order)
    SELECT p.id, p.image_file, 0 FROM merch_products p
    WHERE p.image_file IS NOT NULL AND NOT EXISTS (SELECT 1 FROM merch_product_images i WHERE i.product_id = p.id)`,
  // Foto-Darstellung im Shop: ganz zeigen (contain) oder Ausschnitt (cover + Position/Zoom)
  `ALTER TABLE merch_product_images ADD COLUMN fit TEXT NOT NULL DEFAULT 'contain'`,
  `ALTER TABLE merch_product_images ADD COLUMN pos_x REAL NOT NULL DEFAULT 50`,
  `ALTER TABLE merch_product_images ADD COLUMN pos_y REAL NOT NULL DEFAULT 50`,
  `ALTER TABLE merch_product_images ADD COLUMN zoom REAL NOT NULL DEFAULT 1`,
  // Strafenkatalog: von Admins gepflegte Vorlagen für Abmahnungen
  // (Titel, Beschreibung, Strike-Punkte, optionale Sachstrafe). Mitglieder
  // sehen nur aktive Einträge. strikes.catalog_id merkt sich die Vorlage;
  // der Grund bleibt als eigener (verschlüsselter) Text am Strike.
  `CREATE TABLE IF NOT EXISTS penalty_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT,
    points INTEGER NOT NULL DEFAULT 1 CHECK (points BETWEEN 1 AND 5),
    in_kind_penalty TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE strikes ADD COLUMN catalog_id INTEGER REFERENCES penalty_catalog(id) ON DELETE SET NULL`,
  // Strafen (ersetzen die Strikes): vergebener Katalogeintrag ohne Punkte,
  // Wortlaut als Snapshot, Ablauf offen → erledigt (oder aufgehoben).
  // Die alte Tabelle strikes bleibt unangetastet, wird aber nicht mehr angezeigt.
  `CREATE TABLE IF NOT EXISTS penalties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    catalog_id INTEGER REFERENCES penalty_catalog(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    in_kind_penalty TEXT,
    note TEXT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    given_by_admin_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'revoked')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME,
    resolved_by_admin_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_penalties_person_status ON penalties(person_id, status)`,
  // Strafe = Sachstrafe (Freitext) ODER Geldbetrag (Cent). Bei Geldstrafen ist
  // in_kind_penalty NULL. penalties.amount_cents ist ein Snapshot wie title.
  `ALTER TABLE penalty_catalog ADD COLUMN amount_cents INTEGER`,
  `ALTER TABLE penalties ADD COLUMN amount_cents INTEGER`,
  // Gast-Link: eine Adresse pro Aktion, benannte Zu-/Absage ohne Konto.
  `CREATE TABLE IF NOT EXISTS event_guest_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE,
    revoked_at DATETIME,
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS event_guests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('yes', 'no')),
    secret TEXT NOT NULL UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME,
    FOREIGN KEY (link_id) REFERENCES event_guest_links(id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_event_guests_link ON event_guests(link_id)`,
  // Neue Events sind privat: nur Ersteller und Eingeladene. NULL = Altbestand, weiter für alle sichtbar.
  `ALTER TABLE events ADD COLUMN created_by_admin_id INTEGER`,
  `ALTER TABLE events ADD COLUMN created_by_person_id INTEGER`
];
// Früherer Spaltenname. Muss vor ADD COLUMN coins laufen, sonst legt
// die Migration eine leere zweite Spalte an und die bestehenden Werte bleiben liegen.
try {
  const personCols = db.prepare('PRAGMA table_info(persons)').all() as { name: string }[];
  if (personCols.some((col) => col.name === 'jaeger_coins') && !personCols.some((col) => col.name === 'coins')) {
    db.exec('ALTER TABLE persons RENAME COLUMN jaeger_coins TO coins');
  }
} catch (error) {
  console.error('[DB] Umbenennung coins fehlgeschlagen:', error);
}
for (const sql of migrations) {
  try { db.exec(sql); } catch (_) { /* already exists */ }
}

// ── Strafen: alte Freitexte wie „10€“ einmalig zu Geldbeträgen ────────────
// Idempotent: nur Zeilen ohne Betrag; Texte ohne €-Zeichen bleiben Text.
for (const table of ['penalty_catalog', 'penalties']) {
  try {
    const rows = db.prepare(`SELECT id, in_kind_penalty FROM ${table} WHERE amount_cents IS NULL AND in_kind_penalty LIKE '%€%'`).all() as Array<{ id: number; in_kind_penalty: string }>;
    const update = db.prepare(`UPDATE ${table} SET amount_cents = ?, in_kind_penalty = NULL WHERE id = ?`);
    db.transaction(() => {
      for (const row of rows) {
        const cents = parseEuroPenaltyText(row.in_kind_penalty);
        if (cents != null) update.run(cents, row.id);
      }
    })();
  } catch (error) {
    console.error(`[DB] Umwandlung Geldstrafen (${table}) fehlgeschlagen:`, error);
  }
}

// ── coin_transactions: Buchungsarten für den Club-Hub ergänzen ─────────────
// Die Spalte `kind` hat einen CHECK mit fester Liste; SQLite kann CHECKs nur
// per Tabellen-Neubau ändern. Läuft genau einmal (erkennbar an 'spend_merch'
// im Schema), in einer Transaktion, alle Zeilen werden übernommen.
try {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'coin_transactions'").get() as { sql: string } | undefined;
  if (row && !row.sql.includes('spend_merch')) {
    db.transaction(() => {
      db.exec(`CREATE TABLE coin_transactions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        person_id INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('earn_login', 'earn_rsvp', 'earn_checkin', 'earn_xp_milestone', 'spend_purchase', 'spend_box', 'earn_drop', 'earn_gift', 'spend_gift', 'earn_sell', 'spend_trade', 'spend_merch', 'refund_merch')),
        ref_item_id TEXT,
        ref_person_id INTEGER,
        balance_after INTEGER NOT NULL,
        note TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
      )`);
      db.exec(`INSERT INTO coin_transactions_new (id, person_id, amount, kind, ref_item_id, ref_person_id, balance_after, note, created_at)
        SELECT id, person_id, amount, kind, ref_item_id, ref_person_id, balance_after, note, created_at FROM coin_transactions`);
      db.exec('DROP TABLE coin_transactions');
      db.exec('ALTER TABLE coin_transactions_new RENAME TO coin_transactions');
      db.exec('CREATE INDEX IF NOT EXISTS idx_coin_transactions_person_time ON coin_transactions(person_id, created_at DESC)');
    })();
    console.log('[DB] coin_transactions um Shop-Buchungsarten erweitert');
  }
} catch (e) {
  console.error('[DB] coin_transactions konnte nicht erweitert werden:', e);
}

// ── KI-Chat entfernt: Alt-Tabellen aufräumen ──────────────────────────────
// Der private KI-Chat (ai_access/ai_conversations/ai_messages) wurde
// entfernt. Die Tabellen werden nur gelöscht, wenn sie leer sind – enthalten
// sie Daten, bleiben sie stehen (Warnung im Log), damit beim Start nie still
// Inhalte verloren gehen. Reihenfolge wegen Fremdschlüsseln: Nachrichten zuerst.
for (const table of ['ai_messages', 'ai_conversations', 'ai_access']) {
  try {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    if (!exists) continue;
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
    if (n === 0) {
      db.exec(`DROP TABLE ${table}`);
      console.log(`[DB] Alt-Tabelle ${table} (KI-Chat) entfernt`);
    } else {
      console.warn(`[DB] Alt-Tabelle ${table} enthält ${n} Zeilen – bleibt bestehen. Nach Backup manuell löschen.`);
    }
  } catch (e) {
    console.warn(`[DB] Konnte ${table} nicht prüfen:`, e);
  }
}

// ── Login-Schlüssel (username_key / name_key) synchron halten ───────────────
// Triggers sorgen dafür, dass username_key/name_key bei jedem INSERT/UPDATE
// von username oder name automatisch neu berechnet werden — kein Write-Pfad
// muss angefasst werden. canonical_login wendet dieselbe Normalisierung an
// wie canonicalizeLoginIdentifier auf der JS-Seite (keine Regression bei
// Umlauten/Unicode, da SQLite lower() ASCII-only wäre).
db.exec(`
  DROP TRIGGER IF EXISTS trg_persons_login_keys_i;
  DROP TRIGGER IF EXISTS trg_persons_login_keys_u;
  CREATE TRIGGER trg_persons_login_keys_i AFTER INSERT ON persons
  BEGIN
    UPDATE persons SET username_key = canonical_login(NEW.username), name_key = canonical_login(NEW.name) WHERE id = NEW.id;
  END;
  CREATE TRIGGER trg_persons_login_keys_u AFTER UPDATE OF username, name ON persons
  BEGIN
    UPDATE persons SET username_key = canonical_login(NEW.username), name_key = canonical_login(NEW.name) WHERE id = NEW.id;
  END;
`);

// Bestehende Zeilen einmalig backfillen (nur wo noch keine Schlüssel existieren).
db.prepare(`
  UPDATE persons SET
    username_key = canonical_login(username),
    name_key = canonical_login(name)
  WHERE username_key IS NULL OR name_key IS NULL
`).run();

// Alte Katalog-ID. Der Name bleibt „Waldläufer“, deshalb schlägt ein
// INSERT der neuen ID am Unique-Index (type, name) fehl und der Drop-Seed
// verletzt danach den Fremdschlüssel.
try {
  const hasOldItem = db.prepare("SELECT 1 AS ok FROM shop_items WHERE id = 'wald_jaeger'").get();
  const hasNewItem = db.prepare("SELECT 1 AS ok FROM shop_items WHERE id = 'waldlaeufer'").get();
  if (hasOldItem && !hasNewItem) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.prepare("UPDATE shop_items SET id = 'waldlaeufer' WHERE id = 'wald_jaeger'").run();
      const repoint = [
        "UPDATE shop_drops SET item_id = 'waldlaeufer' WHERE item_id = 'wald_jaeger'",
        "UPDATE person_purchases SET item_id = 'waldlaeufer' WHERE item_id = 'wald_jaeger'",
        "UPDATE persons SET equipped_title_item_id = 'waldlaeufer' WHERE equipped_title_item_id = 'wald_jaeger'",
        "UPDATE persons SET shop_goal_item_id = 'waldlaeufer' WHERE shop_goal_item_id = 'wald_jaeger'",
        "UPDATE shop_trades SET from_item_id = 'waldlaeufer' WHERE from_item_id = 'wald_jaeger'",
        "UPDATE shop_trades SET to_item_id = 'waldlaeufer' WHERE to_item_id = 'wald_jaeger'",
      ];
      for (const sql of repoint) db.exec(sql);
    })();
    db.pragma('foreign_keys = ON');
  }
} catch (error) {
  try { db.pragma('foreign_keys = ON'); } catch { /* pragma bleibt wie gesetzt */ }
  console.error('[DB] Umbenennung waldlaeufer fehlgeschlagen:', error);
}

const seedShopItem = db.prepare(`
  INSERT OR IGNORE INTO shop_items
    (id, type, name, description, cost, level_required, template_key, sort_order, is_active, admin_only, rarity)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
// Heuristik für Seltenheits-Stufen aus Preis + erforderlichem Level.
// Wird nur beim ersten Seed angewendet; Admins können später manuell anpassen.
function deriveRarity(cost: number, levelRequired: number): 'common' | 'rare' | 'epic' | 'legendary' {
  if (cost >= 700 || levelRequired >= 5) return 'legendary';
  if (cost >= 400 || levelRequired >= 4) return 'epic';
  if (cost >= 200 || levelRequired >= 3) return 'rare';
  return 'common';
}
for (const item of DEFAULT_SHOP_ITEMS) {
  seedShopItem.run(
    item.id,
    item.type,
    item.name,
    item.description,
    item.cost,
    item.levelRequired,
    item.templateKey,
    item.sortOrder,
    item.isActive ? 1 : 0,
    item.adminOnly ? 1 : 0,
    deriveRarity(item.cost, item.levelRequired),
  );

  // Bestandsdaten-Mapping: einmalig rarity für bereits existierende Zeilen setzen.
  // Falls ein Admin die Stufe manuell angepasst hat (siehe UPDATE in admin.ts),
  // bleibt sein Wert erhalten — UPDATE WHERE rarity='common' fasst nur unberührte Defaults.
  db.prepare(
    'UPDATE shop_items SET rarity = ? WHERE id = ? AND rarity = ?'
  ).run(deriveRarity(item.cost, item.levelRequired), item.id, 'common');

  const effectValue = getShopEffectValue(item.type, item.templateKey, item.name);
  if (!effectValue) continue;
  const idColumn = item.type === 'title'
    ? 'equipped_title_item_id'
    : item.type === 'calling_card'
      ? 'equipped_calling_card_item_id'
      : 'equipped_theme_item_id';
  const legacyColumn = item.type === 'title'
    ? 'equipped_title'
    : item.type === 'calling_card'
      ? 'equipped_calling_card'
      : 'equipped_theme';
  db.prepare(`UPDATE persons SET ${idColumn} = ? WHERE ${idColumn} IS NULL AND ${legacyColumn} = ?`)
    .run(item.id, effectValue);
}

// ── Mystery-Drops seeden (Phase 2) ───────────────────────────────────────
// Eine Standard-Box: gewichtete Auswahl über alle aktiven, handelbaren
// Items. Gewichtung erzeugt 60 % Common / 30 % Rare / 8 % Epic / 2 % Legendary
// (Erwartungswert ≈ 209 Coins vs. 200 Box-Preis — leichter Anreiz).
const seedDrop = db.prepare(`
  INSERT OR IGNORE INTO shop_drops
    (item_id, weight, box_cost, source_label, is_active)
  VALUES (?, ?, 200, 'standard', 1)
`);
const DROP_WEIGHT_BY_RARITY: Record<'common' | 'rare' | 'epic' | 'legendary', number> = {
  common: 60, rare: 15, epic: 4, legendary: 2,
};
for (const item of DEFAULT_SHOP_ITEMS) {
  if (!item.isActive) continue;
  if (item.adminOnly) continue;          // Admin-Items nicht in Drops
  const weight = DROP_WEIGHT_BY_RARITY[deriveRarity(item.cost, item.levelRequired)] ?? 10;
  seedDrop.run(item.id, weight);
}

// Performance indices (idempotent — IF NOT EXISTS)
try {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_invitees_event_id ON invitees(event_id);
    CREATE INDEX IF NOT EXISTS idx_invitees_person_id ON invitees(person_id);
    CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
    CREATE INDEX IF NOT EXISTS idx_events_response_deadline ON events(response_deadline);
    CREATE INDEX IF NOT EXISTS idx_board_posts_created_at ON board_posts(created_at);
    CREATE INDEX IF NOT EXISTS idx_event_photos_event_id ON event_photos(event_id);
    CREATE INDEX IF NOT EXISTS idx_audit_log_user_time ON audit_log(user_type, user_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_event_messages_event_id ON event_messages(event_id);
    CREATE INDEX IF NOT EXISTS idx_shop_items_catalog ON shop_items(type, is_active, sort_order);
    CREATE INDEX IF NOT EXISTS idx_person_purchases_person ON person_purchases(person_id, item_id);
    -- Login-Schlüssel: indizierter Login-Lookup ersetzt den O(N)-Full-Scan
    -- von SELECT * FROM persons (mit AES-Decrypt pro Zeile) bei jedem Login.
    CREATE INDEX IF NOT EXISTS idx_persons_username_key ON persons(username_key) WHERE username_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_persons_name_key ON persons(name_key);

    -- Filter-/Join-Spalten, die bisher ohne Index auskommen mussten. Ohne diese
    -- Indizes durchsucht SQLite die jeweilige Tabelle bei jedem Request
    -- vollständig (Full Scan) — bei strikes, notifications und
    -- board_post_comments wächst das mit der Nutzung linear.
    CREATE INDEX IF NOT EXISTS idx_strikes_person_status ON strikes(person_id, status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_time ON notifications(user_type, user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_polls_event ON polls(event_id);
    CREATE INDEX IF NOT EXISTS idx_poll_options_poll ON poll_options(poll_id);
    CREATE INDEX IF NOT EXISTS idx_poll_responses_person ON poll_responses(person_id);
    CREATE INDEX IF NOT EXISTS idx_checklists_event ON checklists(event_id);
    CREATE INDEX IF NOT EXISTS idx_date_polls_closed ON date_polls(is_closed);
    CREATE INDEX IF NOT EXISTS idx_date_poll_options_poll ON date_poll_options(poll_id);
    CREATE INDEX IF NOT EXISTS idx_date_poll_votes_person ON date_poll_votes(person_id);
    CREATE INDEX IF NOT EXISTS idx_board_post_comments_post ON board_post_comments(post_id);
    CREATE INDEX IF NOT EXISTS idx_board_poll_options_post ON board_poll_options(post_id);
    CREATE INDEX IF NOT EXISTS idx_board_posts_pinned_time ON board_posts(is_pinned, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_person ON push_subscriptions(person_id);
    CREATE INDEX IF NOT EXISTS idx_carpools_event ON carpools(event_id);
    CREATE INDEX IF NOT EXISTS idx_person_group_memberships_group ON person_group_memberships(group_id);
    CREATE INDEX IF NOT EXISTS idx_event_invitation_steps_event ON event_invitation_steps(event_id);
    CREATE INDEX IF NOT EXISTS idx_event_suggestions_creator ON event_suggestions(creator_person_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_challenge ON webauthn_challenges(challenge);
    CREATE INDEX IF NOT EXISTS idx_registration_requests_status ON registration_requests(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_gear_share_created ON gear_share(created_at DESC);
  `);
  console.log('[DB] Performance indices created/verified');
} catch (e) {
  console.warn('[DB] Index creation failed (non-fatal):', e instanceof Error ? e.message : e);
}

// Seed system settings
const defaultSettings = [
  { key: 'deadline_reminder_hours', value: '24' },
  // Club-Hub: 100 Coins = 1 €, höchstens 50 % des Bestellwerts per Coins
  { key: 'merch_coin_rate', value: '100' },
  { key: 'merch_coin_max_percent', value: '50' },
  { key: 'merch_payment_hint', value: 'Bezahlung bar bei der Abholung.' },
];
for (const setting of defaultSettings) {
  const exists = db.prepare('SELECT 1 FROM system_settings WHERE key = ?').get(setting.key);
  if (!exists) {
    db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)').run(setting.key, setting.value);
  }
}

for (const admin of defaultAdmins) {
  const exists = db.prepare('SELECT 1 FROM admin_users WHERE username = ?').get(admin.username);
  if (!exists) {
    const hash = bcrypt.hashSync(admin.password, 12);
    db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run(admin.username, hash);
  }
}

// Sync all admins to persons table so they can be invited
const allAdmins = db.prepare('SELECT id, username, person_id FROM admin_users').all() as {id: number, username: string, person_id: number | null}[];
for (const admin of allAdmins) {
  let personId = admin.person_id;
  
  if (!personId) {
    // Try to find by name if person_id is missing
    const existingPerson = db.prepare('SELECT id FROM persons WHERE name = ?').get(admin.username) as {id: number} | undefined;
    if (existingPerson) {
      personId = existingPerson.id;
      db.prepare('UPDATE admin_users SET person_id = ? WHERE id = ?').run(personId, admin.id);
    } else {
      // Create new person for admin
      const info = db.prepare('INSERT INTO persons (name, notes) VALUES (?, ?)').run(admin.username, 'Admin Account');
      personId = info.lastInsertRowid as number;
      db.prepare('UPDATE admin_users SET person_id = ? WHERE id = ?').run(personId, admin.id);
    }
  } else {
    // Ensure name is in sync
    db.prepare('UPDATE persons SET name = ? WHERE id = ?').run(admin.username, personId);
  }
}
