import crypto from 'crypto';
import type Database from 'better-sqlite3';

export interface SupportPointInviteResult {
  success: true;
  total: number;
  count: number;
  skipped: number;
  no_profile_names: string[];
}

export class SupportPointInviteError extends Error {
  readonly status: 400 | 404;

  constructor(status: 400 | 404, message: string) {
    super(message);
    this.name = 'SupportPointInviteError';
    this.status = status;
  }
}

interface SupportPointMemberRow {
  id: number;
  name: string;
  password_hash: string | null;
  google_id: string | null;
  is_admin_account: number;
}

function assertPositiveId(id: number, label: string) {
  if (!Number.isInteger(id) || id <= 0) {
    throw new SupportPointInviteError(400, `Ungültige ${label}`);
  }
}

export function addMembersToSupportPoint(
  database: Database.Database,
  supportPointId: number,
  personIds: number[],
): { success: true; added: number } {
  assertPositiveId(supportPointId, 'Stützpunkt-ID');
  const uniquePersonIds = [...new Set(personIds)];
  if (uniquePersonIds.length === 0) {
    throw new SupportPointInviteError(400, 'Personen-Auswahl darf nicht leer sein');
  }

  const supportPoint = database.prepare('SELECT 1 FROM member_groups WHERE id = ?').get(supportPointId);
  if (!supportPoint) {
    throw new SupportPointInviteError(404, 'Stützpunkt nicht gefunden');
  }

  const placeholders = uniquePersonIds.map(() => '?').join(', ');
  const existingPersons = database.prepare(
    `SELECT id FROM persons WHERE id IN (${placeholders})`,
  ).all(...uniquePersonIds) as { id: number }[];
  if (existingPersons.length !== uniquePersonIds.length) {
    throw new SupportPointInviteError(404, 'Mindestens ein Mitglied wurde nicht gefunden');
  }

  const insert = database.prepare(
    'INSERT OR IGNORE INTO person_group_memberships (person_id, group_id) VALUES (?, ?)',
  );
  let added = 0;
  database.transaction(() => {
    for (const personId of uniquePersonIds) {
      added += insert.run(personId, supportPointId).changes;
    }
  })();
  return { success: true, added };
}

export function removeMemberFromSupportPoint(
  database: Database.Database,
  supportPointId: number,
  personId: number,
): { success: true } {
  assertPositiveId(supportPointId, 'Stützpunkt-ID');
  assertPositiveId(personId, 'Personen-ID');

  const supportPoint = database.prepare('SELECT 1 FROM member_groups WHERE id = ?').get(supportPointId);
  if (!supportPoint) {
    throw new SupportPointInviteError(404, 'Stützpunkt nicht gefunden');
  }

  const result = database.prepare(
    'DELETE FROM person_group_memberships WHERE group_id = ? AND person_id = ?',
  ).run(supportPointId, personId);
  if (result.changes === 0) {
    throw new SupportPointInviteError(404, 'Zuordnung nicht gefunden');
  }
  return { success: true };
}

/**
 * Erstellt eine Momentaufnahme der aktuell zugeordneten Mitglieder als
 * Event-Einladungen. Mehrfachzuordnungen und bereits vorhandene Einladungen
 * werden dedupliziert. Die Funktion ist absichtlich DB-injizierbar, damit die
 * Transaktion ohne den produktiven Datenbank-Singleton getestet werden kann.
 */
export function inviteSupportPointsToEvent(
  database: Database.Database,
  eventId: number,
  supportPointIds: number[],
  createToken: () => string = () => crypto.randomBytes(32).toString('hex'),
): SupportPointInviteResult {
  assertPositiveId(eventId, 'Event-ID');

  const uniqueIds = [...new Set(supportPointIds)];
  if (uniqueIds.length === 0) {
    throw new SupportPointInviteError(400, 'Stützpunkt-Auswahl darf nicht leer sein');
  }

  const event = database.prepare('SELECT id, title FROM events WHERE id = ?').get(eventId) as
    | { id: number; title: string }
    | undefined;
  if (!event) {
    throw new SupportPointInviteError(404, 'Event nicht gefunden');
  }

  const placeholders = uniqueIds.map(() => '?').join(', ');
  const existingSupportPoints = database.prepare(
    `SELECT id FROM member_groups WHERE id IN (${placeholders})`,
  ).all(...uniqueIds) as { id: number }[];
  if (existingSupportPoints.length !== uniqueIds.length) {
    throw new SupportPointInviteError(404, 'Stützpunkt nicht gefunden');
  }

  const members = database.prepare(`
    SELECT DISTINCT
      p.id,
      p.name,
      p.password_hash,
      p.google_id,
      EXISTS(SELECT 1 FROM admin_users a WHERE a.person_id = p.id) AS is_admin_account
    FROM persons p
    JOIN person_group_memberships pgm ON pgm.person_id = p.id
    WHERE pgm.group_id IN (${placeholders})
    ORDER BY p.name ASC
  `).all(...uniqueIds) as SupportPointMemberRow[];

  const findInvite = database.prepare(
    'SELECT 1 FROM invitees WHERE event_id = ? AND person_id = ?',
  );
  const insertInvite = database.prepare(
    'INSERT INTO invitees (event_id, person_id, name_snapshot, token) VALUES (?, ?, ?, ?)',
  );
  const insertNotification = database.prepare(`
    INSERT INTO notifications (user_type, user_id, title, message, link)
    VALUES ('person', ?, ?, ?, ?)
  `);

  let count = 0;
  let skipped = 0;
  const noProfileNames: string[] = [];

  database.transaction(() => {
    for (const person of members) {
      if (findInvite.get(eventId, person.id)) {
        skipped++;
        continue;
      }

      // Ohne App-Konto keine Einladung mehr (Antworten nur noch in der App).
      const hasProfile = Boolean(person.password_hash || person.google_id || person.is_admin_account);
      if (!hasProfile) {
        noProfileNames.push(person.name);
        continue;
      }

      const token = createToken();
      insertInvite.run(eventId, person.id, person.name, token);
      insertNotification.run(
        person.id,
        'Neue Einladung',
        `Du wurdest zu "${event.title}" eingeladen.`,
        `/events/${eventId}`,
      );
      count++;
    }
  })();

  return {
    success: true,
    total: members.length,
    count,
    skipped,
    no_profile_names: noProfileNames,
  };
}
