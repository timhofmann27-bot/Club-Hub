import type { Database } from 'better-sqlite3';
import crypto from 'node:crypto';
import { normalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
import { isPersonLoginIdentifierAvailable } from '../lib/loginLookup.ts';

/**
 * Registrierung mit Zugangsschlüssel – gemeinsam für Passwort und Google.
 * Der Schlüssel stammt aus einer freigegebenen Anfrage oder einem
 * Einladungs-Link; ohne ihn entsteht kein Mitglied.
 */
export class RegistrationError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type RegistrationTicket =
  | { kind: 'request'; id: number; name: string; email: string | null; personId: number | null }
  | { kind: 'invite'; id: number };

export type Credentials = { passwordHash: string } | { googleId: string; googleEmail: string | null };

const TAKEN = 'Benutzername oder Anzeigename bereits vergeben';

/** Gibt eine Zugangsanfrage frei: Person anlegen und Schlüssel erzeugen – ganz oder gar nicht. */
export function approveRegistration(db: Database, requestId: number | string, encrypt: (text: string) => string) {
  return db.transaction(() => {
    const request = db.prepare('SELECT * FROM registration_requests WHERE id = ?').get(requestId) as any;
    if (!request) throw new RegistrationError(404, 'Anfrage nicht gefunden');
    if (request.status === 'approved') throw new RegistrationError(409, 'Anfrage wurde bereits genehmigt');

    let personId: number | null = request.person_id
      ? (db.prepare('SELECT id FROM persons WHERE id = ? AND password_hash IS NULL AND google_id IS NULL AND deleted_at IS NULL')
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

/** Prüft Schlüssel und Namen. Wirft RegistrationError. */
export function findRegistration(db: Database, code: string, username: string): RegistrationTicket {
  const request = db.prepare("SELECT * FROM registration_requests WHERE code = ? AND status = 'approved'").get(code) as any;
  if (request) {
    const linked = request.person_id
      ? db.prepare('SELECT id, password_hash, google_id FROM persons WHERE id = ?').get(request.person_id) as any
      : null;
    if (linked?.password_hash || linked?.google_id) {
      throw new RegistrationError(409, 'Diese Registrierung wurde bereits abgeschlossen');
    }
    if (!isPersonLoginIdentifierAvailable(db as any, request.name, linked?.id) ||
        !isPersonLoginIdentifierAvailable(db as any, username, linked?.id)) {
      throw new RegistrationError(409, TAKEN);
    }
    return { kind: 'request', id: request.id, name: request.name, email: request.email ?? null, personId: linked?.id ?? null };
  }

  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(code) as any;
  if (!invite) throw new RegistrationError(400, 'Ungültiger oder nicht genehmigter Registrierungscode');
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    throw new RegistrationError(400, 'Einladungscode abgelaufen');
  }
  if (invite.used_count >= invite.max_uses) {
    throw new RegistrationError(400, 'Maximale Anzahl an Registrierungen für diesen Code erreicht');
  }
  if (!isPersonLoginIdentifierAvailable(db as any, username)) throw new RegistrationError(409, TAKEN);
  return { kind: 'invite', id: invite.id };
}

/** Legt das Mitglied an (bzw. vervollständigt es) und verbraucht den Schlüssel. */
export function finishRegistration(db: Database, ticket: RegistrationTicket, username: string, credentials: Credentials) {
  const passwordHash = 'passwordHash' in credentials ? credentials.passwordHash : null;
  const googleId = 'googleId' in credentials ? credentials.googleId : null;
  const googleEmail = 'googleId' in credentials ? credentials.googleEmail : null;

  const insert = (name: string, email: string | null) => Number(db.prepare(
    'INSERT INTO persons (name, username, email, password_hash, google_id, google_email) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(name, username, email, passwordHash, googleId, googleEmail).lastInsertRowid);

  return db.transaction(() => {
    let personId: number;
    let personName: string;
    let notice: string;

    if (ticket.kind === 'request') {
      // Schlüssel zuerst verbrauchen: zwei gleichzeitige Anfragen legen so
      // nicht zwei Konten an.
      if (db.prepare('DELETE FROM registration_requests WHERE id = ?').run(ticket.id).changes !== 1) {
        throw new RegistrationError(409, 'Diese Registrierung wurde bereits abgeschlossen');
      }
      personName = ticket.name;
      if (ticket.personId) {
        db.prepare('UPDATE persons SET username = ?, password_hash = ?, google_id = ?, google_email = ?, name = COALESCE(name, ?) WHERE id = ?')
          .run(username, passwordHash, googleId, googleEmail, ticket.name, ticket.personId);
        personId = ticket.personId;
        notice = `${ticket.name} (@${username}) hat sein Profil vervollständigt.`;
      } else {
        personId = insert(ticket.name, ticket.email);
        notice = `${ticket.name} (@${username}) hat sich erfolgreich registriert.`;
      }
    } else {
      const invite = db.prepare('SELECT used_by FROM invites WHERE id = ? AND used_count < max_uses').get(ticket.id) as { used_by: string | null } | undefined;
      if (!invite) throw new RegistrationError(400, 'Maximale Anzahl an Registrierungen für diesen Code erreicht');
      personName = username;
      personId = insert(username, null);
      let usedBy: string[] = [];
      try { usedBy = JSON.parse(invite.used_by || '[]'); } catch { /* unlesbarer Altbestand */ }
      usedBy.push(username);
      db.prepare('UPDATE invites SET used_count = used_count + 1, used_by = ? WHERE id = ?').run(JSON.stringify(usedBy), ticket.id);
      notice = `${username} (@${username}) hat sich per Einladungs-Link registriert.`;
    }

    db.prepare("INSERT INTO notifications (user_type, title, message, link) VALUES ('admin', 'Neues Mitglied registriert', ?, '/persons')").run(notice);
    return { personId, personName, notice };
  })();
}
