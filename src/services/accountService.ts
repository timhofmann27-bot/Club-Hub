import crypto from 'node:crypto';
import bcrypt from '../api/bcryptCompat.ts';
import { getAccountsDb, isLoginNameFree } from '../db/accounts.ts';
import { db, getTeamDb } from '../db/index.ts';
import { currentTeamId, DEFAULT_TEAM_ID, type TeamId } from '../db/teams.ts';
import { canonicalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import { isPersonLoginIdentifierAvailable } from '../lib/loginLookup.ts';

export interface Account {
  id: number;
  username: string;
  display_name: string | null;
  password_hash: string | null;
  former_password_hash: string | null;
  google_id: string | null;
  google_email: string | null;
  totp_secret: string | null;
  failed_login_attempts: number;
  locked_until: string | null;
  sessions_valid_from: number;
}

const one = (sql: string, ...params: unknown[]) => getAccountsDb().prepare(sql).get(...params) as Account | undefined;
const run = (sql: string, ...params: unknown[]) => getAccountsDb().prepare(sql).run(...params).changes;

export const getAccount = (id: number) => one('SELECT * FROM accounts WHERE id = ?', id);
export const findAccountByGoogleId = (sub: string) => one('SELECT * FROM accounts WHERE google_id = ?', sub);

/** Anmeldename geht vor, danach zählen Anzeigename und früherer Name. */
export function findAccountForLogin(identifier: string): Account | undefined {
  const key = canonicalizeLoginIdentifier(identifier);
  if (!key) return undefined;
  return one('SELECT * FROM accounts WHERE username_key = ?', key)
    ?? one('SELECT a.* FROM accounts a JOIN account_aliases x ON x.account_id = a.id WHERE x.login_key = ?', key);
}

/** Konto eines Mitglieds im aktuellen Team. */
export function accountOfPerson(personId: number, teamId: TeamId = currentTeamId()): Account | undefined {
  return one('SELECT a.* FROM accounts a JOIN memberships m ON m.account_id = a.id WHERE m.team_id = ? AND m.person_id = ?', teamId, personId);
}

/** Mitglied, das zum Konto im angegebenen Team gehört. */
export function personOfAccount(accountId: number, teamId: TeamId = currentTeamId()): number | null {
  const row = getAccountsDb().prepare('SELECT person_id FROM memberships WHERE account_id = ? AND team_id = ?').get(accountId, teamId) as { person_id: number } | undefined;
  return row?.person_id ?? null;
}

export interface Membership { teamId: TeamId; personId: number }

/** Alle Teams eines Kontos; das erste gilt, solange der Browser keines nennt. */
export const membershipsOf = (accountId: number) => getAccountsDb().prepare(`
  SELECT team_id AS teamId, person_id AS personId FROM memberships WHERE account_id = ? ORDER BY team_id != ?, created_at, team_id
`).all(accountId, DEFAULT_TEAM_ID) as Membership[];

export const isTeamAdmin = ({ teamId, personId }: Membership): boolean =>
  !!getTeamDb(teamId).prepare('SELECT 1 FROM admin_users WHERE person_id = ?').get(personId);

// Vergleich gegen einen festen Hash, damit „Konto unbekannt“ gleich lange dauert.
const DUMMY_HASH = '$2b$10$nkb9SQMHLeA/foGAs9YTFOjejDYBjPi9bCny5WJSPrnvK.1z.Kzu2';

export async function passwordMatches(account: Account | undefined, password: string): Promise<boolean> {
  const primary = await bcrypt.compare(password, account?.password_hash ?? DUMMY_HASH);
  const former = account?.former_password_hash ? await bcrypt.compare(password, account.former_password_hash) : false;
  return !!account?.password_hash && (primary || former);
}

export const isLocked = (account: Account) => !!account.locked_until && new Date(account.locked_until) > new Date();

/** Zählt einen Fehlversuch; ab dem fünften ist das Konto 30 Minuten gesperrt. */
export function registerFailedLogin(account: Account): boolean {
  const attempts = account.failed_login_attempts + 1;
  const locked = attempts >= 5;
  run('UPDATE accounts SET failed_login_attempts = failed_login_attempts + 1, locked_until = COALESCE(?, locked_until) WHERE id = ?',
    locked ? new Date(Date.now() + 30 * 60_000).toISOString() : null, account.id);
  return locked;
}

export const resetFailedLogins = (accountId: number) =>
  run('UPDATE accounts SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?', accountId);

/**
 * Darf ein Mitglied so heißen? Nur das Team zählt: Ein Konto kann sich jeder
 * anlegen und darf damit keinem Team einen Namen wegnehmen. Ob ein ANMELDEname
 * frei ist, prüfen `isLoginNameFree` und `changeLoginName`.
 */
export function isMemberNameFree(name: string, personId?: number): boolean {
  return isPersonLoginIdentifierAvailable(db as any, name, personId);
}

export type Credentials = { passwordHash: string } | { googleId: string; googleEmail: string | null };

/** Neues Konto ohne Team. */
export function createAccount(username: string, displayName: string | null, credentials: Credentials): number {
  if (!isLoginNameFree(username)) throw new LoginNameTakenError('Benutzername bereits vergeben');
  const google = 'googleId' in credentials ? credentials : null;
  return Number(getAccountsDb().prepare(`
    INSERT INTO accounts (username, username_key, display_name, password_hash, google_id, google_email) VALUES (?, ?, ?, ?, ?, ?)
  `).run(username, canonicalizeLoginIdentifier(username), displayName, 'passwordHash' in credentials ? credentials.passwordHash : null,
    google?.googleId ?? null, google?.googleEmail ?? null).lastInsertRowid);
}

/** Konto wird Mitglied im aktuellen Team; `personId` ist das Profil dazu. */
export function addMembership(accountId: number, personId: number, name: string): void {
  getAccountsDb().transaction(() => {
    run('INSERT OR IGNORE INTO teams (id) VALUES (?)', currentTeamId());
    run('INSERT INTO memberships (account_id, team_id, person_id) VALUES (?, ?, ?)', accountId, currentTeamId(), personId);
    db.prepare('UPDATE persons SET has_account = 1 WHERE id = ?').run(personId);
    copyPushSubscriptions(accountId, personId);
    mirrorCredentials(accountId);
    followDisplayName(personId, '', name);
  })();
}

/** Geräte, die schon Push bekommen, bekommen ihn auch vom neuen Team. */
function copyPushSubscriptions(accountId: number, personId: number): void {
  const other = membershipsOf(accountId).find((m) => m.teamId !== currentTeamId());
  if (!other) return;
  const add = db.prepare('INSERT OR REPLACE INTO push_subscriptions (person_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)');
  for (const s of getTeamDb(other.teamId).prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE person_id = ?').all(other.personId) as any[]) {
    add.run(personId, s.endpoint, s.p256dh, s.auth);
  }
}

/** Konto ohne Team löschen. Mit Team führt der Weg über das Profil (accountDeletion.ts). */
export const deleteTeamlessAccount = (accountId: number): boolean =>
  run('DELETE FROM accounts WHERE id = ? AND NOT EXISTS (SELECT 1 FROM memberships WHERE account_id = ?)', accountId, accountId) === 1;

/** Der Anzeigename gilt auch beim Anmelden – nach dem Umbenennen der neue. */
export function followDisplayName(personId: number, previous: string, name: string): void {
  const account = accountOfPerson(personId);
  if (!account || previous === name) return;
  getAccountsDb().transaction(() => {
    // In einem anderen Team kann der alte Name noch gelten.
    const stillUsed = membershipsOf(account.id).some((m) => m.teamId !== currentTeamId()
      && getTeamDb(m.teamId).prepare('SELECT name FROM persons WHERE id = ?').pluck().get(m.personId) === previous);
    if (!stillUsed) run('DELETE FROM account_aliases WHERE account_id = ? AND login_key = ?', account.id, canonicalizeLoginIdentifier(previous));
    if (isLoginNameFree(name)) run('INSERT INTO account_aliases (login_key, account_id) VALUES (?, ?)', canonicalizeLoginIdentifier(name), account.id);
  })();
}

export class LoginNameTakenError extends Error {}

export function changeLoginName(accountId: number, username: string): void {
  if (!isLoginNameFree(username, accountId)) throw new LoginNameTakenError('Benutzername bereits vergeben');
  getAccountsDb().transaction(() => {
    run('DELETE FROM account_aliases WHERE login_key = ?', canonicalizeLoginIdentifier(username));
    run('UPDATE accounts SET username = ?, username_key = ? WHERE id = ?', username, canonicalizeLoginIdentifier(username), accountId);
    for (const { teamId, personId } of membershipsOf(accountId)) {
      const team = getTeamDb(teamId);
      team.prepare('UPDATE admin_users SET username = ? WHERE person_id = ?').run(username, personId);
      // Heißt in einem Team schon jemand so, bleibt der Benutzername dort leer.
      const shown = isPersonLoginIdentifierAvailable(team as any, username, personId) ? username : null;
      team.prepare('UPDATE persons SET username = ? WHERE id = ? AND username IS NOT NULL').run(shown, personId);
    }
  })();
}

/** Setzt das Passwort und beendet alle Sitzungen, die davor begonnen haben. */
export function setPassword(accountId: number, passwordHash: string): void {
  getAccountsDb().transaction(() => {
    run(`UPDATE accounts SET password_hash = ?, former_password_hash = NULL, failed_login_attempts = 0, locked_until = NULL,
      sessions_valid_from = ? WHERE id = ?`, passwordHash, Math.floor(Date.now() / 1000), accountId);
    mirrorCredentials(accountId);
  })();
}

export function setGoogle(accountId: number, google: { id: string; email: string | null } | null): void {
  getAccountsDb().transaction(() => {
    run('UPDATE accounts SET google_id = ?, google_email = ? WHERE id = ?', google?.id ?? null, google?.email ?? null, accountId);
    mirrorCredentials(accountId);
  })();
}

export function setTotpSecret(accountId: number, secret: string | null): void {
  getAccountsDb().transaction(() => {
    run('UPDATE accounts SET totp_secret = ? WHERE id = ?', secret, accountId);
    mirrorCredentials(accountId);
  })();
}

/** Mitglied verlässt das Team. Das Konto bleibt – es gehört dem Menschen, nicht dem Team. */
export function removeMembership(personId: number, teamId: TeamId = currentTeamId()): void {
  getAccountsDb().transaction(() => {
    const account = accountOfPerson(personId, teamId);
    if (!account) return;
    run('DELETE FROM memberships WHERE account_id = ? AND team_id = ?', account.id, teamId);
    getTeamDb(teamId).prepare('UPDATE persons SET has_account = 0 WHERE id = ?').run(personId);
  })();
}

/**
 * Kopie der Zugangsdaten im ersten Team, damit die App-Version vor den
 * gemeinsamen Konten im Notfall weiterläuft. Maßgeblich ist immer accounts.db;
 * andere Teams bekommen nie Zugangsdaten.
 */
function mirrorCredentials(accountId: number): void {
  const a = getAccount(accountId);
  const personId = personOfAccount(accountId, DEFAULT_TEAM_ID);
  if (!a || !personId) return;
  const team = getTeamDb(DEFAULT_TEAM_ID);
  const admins = team.prepare('UPDATE admin_users SET password_hash = COALESCE(?, password_hash), totp_secret = ? WHERE person_id = ?')
    .run(a.password_hash, a.totp_secret, personId).changes;
  // Die vorige Version fragt Mitglieder nicht nach 2FA: Admins deshalb kein
  // neues Mitglieds-Passwort geben, nur ein vorhandenes aktualisieren.
  team.prepare(`UPDATE persons SET google_id = ?, google_email = ?, password_hash = CASE WHEN ? AND password_hash IS NULL THEN NULL ELSE ? END WHERE id = ?`)
    .run(a.google_id, a.google_email, admins > 0 ? 1 : 0, a.password_hash, personId);
}

/** Macht ein Mitglied mit Konto im aktuellen Team zum Admin. */
export function promoteToAdmin(personId: number): number {
  const a = accountOfPerson(personId);
  if (!a) throw new Error('Mitglied ohne Konto');
  // '!' passt auf kein Passwort; das echte setzt mirrorCredentials im ersten Team.
  const id = Number(db.prepare("INSERT INTO admin_users (username, password_hash, person_id) VALUES (?, '!', ?)").run(a.username, personId).lastInsertRowid);
  mirrorCredentials(a.id);
  return id;
}

/** Nach dem Entzug der Admin-Rolle: Zugangsdaten beim Mitglied hinterlegen. */
export function demoteToMember(personId: number): void {
  const a = accountOfPerson(personId);
  if (!a || currentTeamId() !== DEFAULT_TEAM_ID) return;
  db.prepare('UPDATE persons SET username = COALESCE(username, ?), password_hash = ? WHERE id = ?').run(a.username, a.password_hash, personId);
}

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

export function revokeSession(token: string, expiresAt: Date): void {
  run('DELETE FROM revoked_sessions WHERE expires_at < ?', new Date().toISOString());
  run('INSERT OR IGNORE INTO revoked_sessions (token_hash, expires_at) VALUES (?, ?)', hashToken(token), expiresAt.toISOString());
}

export const isSessionRevoked = (token: string) =>
  !!getAccountsDb().prepare('SELECT 1 FROM revoked_sessions WHERE token_hash = ?').get(hashToken(token));
