import type { Database } from 'better-sqlite3';
import crypto from 'node:crypto';
import { getAccountsDb } from '../db/accounts.ts';
import { db as teamDb, encrypt as encryptText, findTeamWith, teamName } from '../db/index.ts';
import { currentTeamId, runInTeam } from '../db/teams.ts';
import { accountOfPerson, addMembership, getAccount, personOfAccount } from './accountService.ts';
import { canonicalizeLoginIdentifier, normalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import { isPersonLoginIdentifierAvailable } from '../lib/loginLookup.ts';

/**
 * Einem Team beitreten. Ein Konto kann sich jeder anlegen; ins Team kommt man
 * nur mit dem Code eines Einladungs-Links (oder dem Schlüssel aus einer früher
 * freigegebenen Zugangsanfrage). Tests: tests/joinTeam.test.ts
 */
export class RegistrationError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const TAKEN = 'Benutzername oder Anzeigename bereits vergeben';

/** Gibt eine Zugangsanfrage frei: Person anlegen und Schlüssel erzeugen – ganz oder gar nicht. */
export function approveRegistration(db: Database, requestId: number | string, encrypt: (text: string) => string) {
  return db.transaction(() => {
    const request = db.prepare('SELECT * FROM registration_requests WHERE id = ?').get(requestId) as any;
    if (!request) throw new RegistrationError(404, 'Anfrage nicht gefunden');
    if (request.status === 'approved') throw new RegistrationError(409, 'Anfrage wurde bereits genehmigt');

    let personId: number | null = request.person_id
      ? (db.prepare('SELECT id FROM persons WHERE id = ? AND has_account = 0 AND deleted_at IS NULL')
        .get(request.person_id) as { id: number } | undefined)?.id ?? null
      : null;
    if (!personId) {
      const username = normalizeLoginIdentifier(request.name.toLowerCase().replace(/\s+/g, '.'));
      if (!isPersonLoginIdentifierAvailable(db as any, request.name) || !isPersonLoginIdentifierAvailable(db as any, username)) {
        throw new RegistrationError(409, TAKEN);
      }
      personId = Number(db.prepare('INSERT INTO persons (name, username, email) VALUES (?, ?, ?)')
        .run(request.name, username, request.email ? encrypt(request.email) : null).lastInsertRowid);
    }

    const code = crypto.randomBytes(32).toString('hex').toUpperCase();
    db.prepare("UPDATE registration_requests SET status = 'approved', code = ?, person_id = ? WHERE id = ?").run(code, personId, request.id);
    return { code, personId, name: request.name as string };
  })();
}

/**
 * Mitglied löschen. Ein noch offener Registrierungslink aus der Freigabe
 * verfällt mit – sonst käme die Person darüber sofort wieder herein.
 */
export function deletePerson(db: Database, personId: number | string): void {
  db.transaction(() => {
    db.prepare("UPDATE registration_requests SET status = 'rejected', code = NULL, person_id = NULL WHERE person_id = ?").run(personId);
    db.prepare('DELETE FROM persons WHERE id = ?').run(personId);
  })();
}

type Ticket =
  | { kind: 'request'; id: number; name: string; email: string | null; personId: number | null }
  | { kind: 'invite'; id: number; needsApproval: boolean };

/** Ohne 0/O und 1/I/L: Der Code wird auch abgetippt. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const createInviteCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');

/** „abcd-2345“ oder „ABCD 2345“ → „ABCD2345“ */
const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const isActivePerson = (id: number) => !!teamDb.prepare('SELECT 1 FROM persons WHERE id = ? AND deleted_at IS NULL').get(id);
/** Profil, das noch zu keinem Konto gehört. */
const unclaimed = (id: number | null): number | null => (id && isActivePerson(id) && !accountOfPerson(id) ? id : null);
const isNameFree = (name: string, exceptId?: number) => isPersonLoginIdentifierAvailable(teamDb as any, name, exceptId);

const UNKNOWN_CODE = 'Diesen Code gibt es nicht (mehr). Bitte frag nach einem neuen Einladungs-Link.';

/** Führt `fn` im Team aus, zu dem der Code gehört. */
export function inInvitedTeam<T>(rawCode: string, fn: () => T): T {
  const code = normalizeCode(rawCode);
  const team = findTeamWith("SELECT 1 FROM (SELECT code FROM invites UNION ALL SELECT code FROM registration_requests WHERE status = 'approved') WHERE code = ?", code);
  if (!team) throw new RegistrationError(404, UNKNOWN_CODE);
  return runInTeam(team, fn);
}

function findTicket(rawCode: string): Ticket {
  const code = normalizeCode(rawCode);
  const request = teamDb.prepare("SELECT id, name, email, person_id FROM registration_requests WHERE code = ? AND status = 'approved'").get(code) as any;
  if (request) return { kind: 'request', id: request.id, name: request.name, email: request.email || null, personId: unclaimed(request.person_id) };

  const invite = teamDb.prepare('SELECT * FROM invites WHERE code = ?').get(code) as any;
  if (!invite) throw new RegistrationError(404, UNKNOWN_CODE);
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    throw new RegistrationError(410, 'Dieser Einladungs-Link ist abgelaufen. Bitte frag nach einem neuen.');
  }
  if (invite.used_count >= invite.max_uses) {
    throw new RegistrationError(410, 'Dieser Einladungs-Link ist aufgebraucht. Bitte frag nach einem neuen.');
  }
  return { kind: 'invite', id: invite.id, needsApproval: !!invite.needs_approval };
}

/** Was der Link verrät, bevor man sich anmeldet. Wirft bei ungültigem Code. */
export function previewInvite(code: string): { teamName: string | null; needsApproval: boolean } {
  const ticket = findTicket(code);
  return { teamName: teamName(currentTeamId()), needsApproval: ticket.kind === 'invite' && ticket.needsApproval };
}

export interface JoinResult { teamId: string; status: 'joined' | 'pending'; personId: number | null; title: string; notice: string; link: string }

const inBothDatabases = <T>(fn: () => T): T => getAccountsDb().transaction(() => teamDb.transaction(fn)())();

/**
 * Tritt dem aktuellen Team bei – ganz oder gar nicht. Heißt schon ein Profil
 * ohne Konto so (vom Trainer angelegt), wird daraus eine Anfrage: Nur ein Admin
 * kann bestätigen, dass es dieselbe Person ist.
 */
export function joinTeam(accountId: number, code: string, wantedName?: string | null): JoinResult {
  return inBothDatabases(() => {
    const account = getAccount(accountId);
    if (!account) throw new RegistrationError(401, 'Bitte neu anmelden.');
    if (personOfAccount(accountId)) throw new RegistrationError(409, 'Du bist schon in diesem Team.');
    const ticket = findTicket(code);
    const name = ticket.kind === 'request' ? ticket.name : wantedName || account.display_name || account.username;
    let personId = ticket.kind === 'request' ? ticket.personId : null;
    let needsApproval = ticket.kind === 'invite' && ticket.needsApproval;
    if (!personId && !isNameFree(name)) {
      personId = unclaimedByName(name);
      if (!personId) throw new RegistrationError(409, `„${name}“ heißt im Team schon jemand. Bitte wähle einen anderen Namen.`);
      needsApproval = true;
    }
    redeem(ticket, account.username);

    let result: JoinResult;
    if (needsApproval) {
      // Sonst verbraucht wiederholtes Anfragen den Code und benachrichtigt die Admins jedes Mal.
      if (hasPendingRequest(accountId)) throw new RegistrationError(409, 'Deine Anfrage wartet schon auf Bestätigung.');
      getAccountsDb().prepare(`
        INSERT INTO join_requests (account_id, team_id, name, person_id) VALUES (?, ?, ?, ?)
        ON CONFLICT (account_id, team_id) DO UPDATE SET name = excluded.name, person_id = excluded.person_id,
          status = 'pending', created_at = CURRENT_TIMESTAMP
      `).run(accountId, currentTeamId(), name, personId);
      result = { teamId: currentTeamId(), status: 'pending', personId: null, title: 'Beitrittsanfrage', notice: `${name} (@${account.username}) möchte beitreten.`, link: '/persons?tab=anfragen' };
    } else {
      const id = becomeMember(accountId, name, personId, ticket.kind === 'request' ? ticket.email : null);
      result = { teamId: currentTeamId(), status: 'joined', personId: id, title: 'Neues Mitglied', notice: `${name} (@${account.username}) ist beigetreten.`, link: '/persons' };
    }
    teamDb.prepare("INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', ?, ?, ?)").run(result.title, result.notice, result.link);
    return result;
  });
}

function unclaimedByName(name: string): number | null {
  const key = canonicalizeLoginIdentifier(name);
  const ids = teamDb.prepare('SELECT id FROM persons WHERE name_key = ? OR username_key = ?').pluck().all(key, key) as number[];
  return ids.length === 1 ? unclaimed(ids[0]) : null;
}

/** Verbraucht den Code. */
function redeem(ticket: Ticket, username: string): void {
  if (ticket.kind === 'request') {
    teamDb.prepare('DELETE FROM registration_requests WHERE id = ?').run(ticket.id);
    return;
  }
  const previous = teamDb.prepare('SELECT used_by FROM invites WHERE id = ?').pluck().get(ticket.id) as string | null;
  let usedBy: string[] = [];
  try { usedBy = JSON.parse(previous || '[]'); } catch { /* unlesbarer Altbestand */ }
  teamDb.prepare('UPDATE invites SET used_count = used_count + 1, used_by = ? WHERE id = ?').run(JSON.stringify([...usedBy, username]), ticket.id);
}

function becomeMember(accountId: number, name: string, existingId: number | null, email: string | null): number {
  const { username } = getAccount(accountId)!;
  // Heißt im Team schon jemand so, bleibt der Benutzername im Profil leer. Anmelden geht trotzdem.
  const shownUsername = isNameFree(username, existingId ?? undefined) ? username : null;
  let personId = existingId;
  if (personId) teamDb.prepare('UPDATE persons SET username = ? WHERE id = ?').run(shownUsername, personId);
  else {
    personId = Number(teamDb.prepare('INSERT INTO persons (name, username, email) VALUES (?, ?, ?)')
      .run(name, shownUsername, email ? encryptText(email) : null).lastInsertRowid);
  }
  addMembership(accountId, personId, name);
  getAccountsDb().prepare('DELETE FROM join_requests WHERE account_id = ? AND team_id = ?').run(accountId, currentTeamId());
  return personId;
}

export interface JoinRequest { id: number; accountId: number; name: string; username: string; personId: number | null; createdAt: string }

/** Offene Anfragen des Teams. `personId`: wird mit diesem Profil verbunden. */
export const listJoinRequests = () => (getAccountsDb().prepare(`
  SELECT r.id, r.account_id AS accountId, r.name, a.username, r.person_id AS personId, r.created_at AS createdAt
  FROM join_requests r JOIN accounts a ON a.id = r.account_id
  WHERE r.team_id = ? AND r.status = 'pending' ORDER BY r.id
`).all(currentTeamId()) as JoinRequest[]).map((r) => ({ ...r, personId: unclaimed(r.personId) }));

const hasPendingRequest = (accountId: number) =>
  !!getAccountsDb().prepare("SELECT 1 FROM join_requests WHERE account_id = ? AND team_id = ? AND status = 'pending'").get(accountId, currentTeamId());

/** Stand der eigenen Anfragen über alle Teams; eine offene geht vor. */
export const joinRequestStatus = (accountId: number) =>
  (getAccountsDb().prepare("SELECT status FROM join_requests WHERE account_id = ? ORDER BY status != 'pending', id DESC LIMIT 1").pluck().get(accountId) ?? null) as 'pending' | 'rejected' | null;

export function approveJoinRequest(requestId: number): { personId: number; name: string } {
  return inBothDatabases(() => {
    const request = listJoinRequests().find((r) => r.id === requestId);
    if (!request) throw new RegistrationError(404, 'Diese Anfrage gibt es nicht mehr.');
    if (!request.personId && !isNameFree(request.name)) {
      throw new RegistrationError(409, `„${request.name}“ heißt inzwischen schon jemand. Lehne die Anfrage ab und bitte um einen anderen Namen.`);
    }
    return { personId: becomeMember(request.accountId, request.name, request.personId, null), name: request.name };
  });
}

export function rejectJoinRequest(requestId: number): void {
  const { changes } = getAccountsDb().prepare("UPDATE join_requests SET status = 'rejected' WHERE id = ? AND team_id = ? AND status = 'pending'")
    .run(requestId, currentTeamId());
  if (!changes) throw new RegistrationError(404, 'Diese Anfrage gibt es nicht mehr.');
}
