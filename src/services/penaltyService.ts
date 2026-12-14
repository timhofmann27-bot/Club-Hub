import type Database from 'better-sqlite3';
import { eventVisibleTo, viewerForAdmin, viewerForPerson, type EventViewer } from '../api/eventVisibility.ts';

/**
 * Strafen: an Mitglieder vergebene Einträge aus dem Strafenkatalog
 * (ersetzen die früheren Punkte-Strikes). Titel und Sachstrafe werden beim
 * Vergeben als Snapshot gespeichert – spätere Änderungen am Katalog ändern
 * vergebene Strafen nicht. Ablauf: open → done (Sachstrafe eingelöst),
 * revoked = aufgehoben (Fehlvergabe). DB injizierbar (tests/penalties.test.ts).
 */
export type PenaltyStatus = 'open' | 'done' | 'revoked';

export interface IssuePenaltyInput {
  personIds: number[];
  catalogId: number;
  eventId: number | null;
  note: string | null;
  adminId: number | null;
}

export interface PenaltyPerson {
  id: number;
  name: string;
}

export interface IssuePenaltyResult {
  created: number;
  title: string;
  inKindPenalty: string | null;
  amountCents: number | null;
  persons: PenaltyPerson[];
}

export interface PenaltyRow {
  id: number;
  person_id: number;
  person_name?: string;
  catalog_id: number | null;
  title: string;
  in_kind_penalty: string | null;
  amount_cents: number | null;
  note: string | null;
  event_id: number | null;
  event_title: string | null;
  status: PenaltyStatus;
  created_at: string;
  resolved_at: string | null;
}

export class PenaltyError extends Error {
  readonly status: 400 | 404;

  constructor(status: 400 | 404, message: string) {
    super(message);
    this.name = 'PenaltyError';
    this.status = status;
  }
}

type Transform = (value: string) => string;

export function issuePenalties(
  database: Database.Database,
  input: IssuePenaltyInput,
  encryptNote: Transform,
): IssuePenaltyResult {
  const personIds = [...new Set(input.personIds)];
  if (personIds.length === 0) throw new PenaltyError(400, 'Mindestens ein Mitglied auswählen');

  const entry = database
    .prepare('SELECT id, title, in_kind_penalty, amount_cents, is_active FROM penalty_catalog WHERE id = ?')
    .get(input.catalogId) as { id: number; title: string; in_kind_penalty: string | null; amount_cents: number | null; is_active: number } | undefined;
  if (!entry) throw new PenaltyError(404, 'Katalogeintrag nicht gefunden');
  if (entry.is_active !== 1) throw new PenaltyError(400, 'Dieser Katalogeintrag ist deaktiviert');

  const placeholders = personIds.map(() => '?').join(', ');
  const rows = database
    .prepare(`SELECT id, name FROM persons WHERE deleted_at IS NULL AND id IN (${placeholders})`)
    .all(...personIds) as PenaltyPerson[];
  const byId = new Map(rows.map((p) => [p.id, p]));
  if (personIds.some((id) => !byId.has(id))) {
    throw new PenaltyError(404, 'Mindestens ein ausgewähltes Mitglied wurde nicht gefunden');
  }

  if (input.eventId !== null && input.eventId !== undefined) {
    const viewer = input.adminId != null
      ? viewerForAdmin(database, input.adminId)
      : { adminId: null, personId: null };
    if (!eventVisibleTo(database, input.eventId, viewer)) {
      throw new PenaltyError(404, 'Aktion nicht gefunden');
    }
  }

  const persons = personIds.map((id) => byId.get(id)!);
  const note = input.note ? encryptNote(input.note) : null;
  database.transaction(() => {
    const insert = database.prepare(`
      INSERT INTO penalties (person_id, catalog_id, title, in_kind_penalty, amount_cents, note, event_id, given_by_admin_id, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')
    `);
    for (const person of persons) {
      insert.run(person.id, entry.id, entry.title, entry.in_kind_penalty, entry.amount_cents ?? null, note, input.eventId ?? null, input.adminId);
    }
  })();

  return { created: persons.length, title: entry.title, inKindPenalty: entry.in_kind_penalty, amountCents: entry.amount_cents ?? null, persons };
}

/** Setzt den Status; done/revoked merken Zeitpunkt + Admin, open setzt das zurück. */
export function setPenaltyStatus(
  database: Database.Database,
  id: number,
  status: PenaltyStatus,
  adminId: number | null,
): { person_id: number; title: string } {
  const row = database.prepare('SELECT person_id, title FROM penalties WHERE id = ?').get(id) as
    | { person_id: number; title: string }
    | undefined;
  if (!row) throw new PenaltyError(404, 'Strafe nicht gefunden');
  if (status === 'open') {
    database.prepare("UPDATE penalties SET status = 'open', resolved_at = NULL, resolved_by_admin_id = NULL WHERE id = ?").run(id);
  } else {
    database
      .prepare('UPDATE penalties SET status = ?, resolved_at = CURRENT_TIMESTAMP, resolved_by_admin_id = ? WHERE id = ?')
      .run(status, adminId, id);
  }
  return row;
}

const SELECT_ROWS = `
  SELECT pe.id, pe.person_id, p.name AS person_name, pe.catalog_id, pe.title, pe.in_kind_penalty, pe.amount_cents,
         pe.note, pe.event_id, e.title AS event_title, pe.status, pe.created_at, pe.resolved_at
  FROM penalties pe
  JOIN persons p ON p.id = pe.person_id
  LEFT JOIN events e ON e.id = pe.event_id
`;

function decryptRows(
  database: Database.Database,
  rows: PenaltyRow[],
  decryptNote: Transform,
  viewer: EventViewer,
): PenaltyRow[] {
  const visibility = new Map<number, boolean>();
  return rows.map((r) => {
    if (r.event_id != null && !visibility.has(r.event_id)) {
      visibility.set(r.event_id, eventVisibleTo(database, r.event_id, viewer));
    }
    const hidden = r.event_id != null && !visibility.get(r.event_id);
    return {
      ...r,
      note: r.note ? decryptNote(r.note) : null,
      event_id: hidden ? null : r.event_id,
      event_title: hidden ? null : r.event_title,
    };
  });
}

/** Admin-Liste. Aufgehobene nur bei status 'all'; gelöschte Konten nie. */
export function listPenalties(
  database: Database.Database,
  { status, adminId }: { status: 'open' | 'done' | 'all'; adminId?: number | null },
  decryptNote: Transform,
): PenaltyRow[] {
  const where = status === 'all' ? '' : 'AND pe.status = ?';
  const params = status === 'all' ? [] : [status];
  const rows = database
    .prepare(`${SELECT_ROWS} WHERE p.deleted_at IS NULL ${where} ORDER BY pe.status = 'open' DESC, pe.created_at DESC, pe.id DESC`)
    .all(...params) as PenaltyRow[];
  const viewer = adminId != null ? viewerForAdmin(database, adminId) : { adminId: null, personId: null };
  return decryptRows(database, rows, decryptNote, viewer);
}

/** Eigene Strafen eines Mitglieds: offene zuerst, aufgehobene nie. */
export function listOwnPenalties(database: Database.Database, personId: number, decryptNote: Transform): PenaltyRow[] {
  const rows = database
    .prepare(`${SELECT_ROWS} WHERE pe.person_id = ? AND pe.status != 'revoked' ORDER BY pe.status = 'open' DESC, pe.created_at DESC, pe.id DESC`)
    .all(personId) as PenaltyRow[];
  return decryptRows(database, rows, decryptNote, viewerForPerson(database, personId));
}
