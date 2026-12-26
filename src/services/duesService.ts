import type Database from 'better-sqlite3';

/**
 * Beiträge: ein Betrag, den ausgewählte Mitglieder zahlen. Die App merkt sich
 * nur, wer bezahlt hat – sie bewegt kein Geld. DB injizierbar (tests/dues.test.ts).
 */
export type DueStatus = 'open' | 'paid' | 'waived';

export interface DuePerson {
  person_id: number;
  name: string;
  status: DueStatus;
  resolved_at: string | null;
}

export interface Due {
  id: number;
  title: string;
  amount_cents: number;
  due_date: string | null;
  reminded_at: string | null;
  created_at: string;
  people: DuePerson[];
}

export interface OwnDue {
  id: number;
  title: string;
  amount_cents: number;
  due_date: string | null;
  status: DueStatus;
  resolved_at: string | null;
}

export class DueError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Db = Database.Database;
type DueRow = Omit<Due, 'people'>;

export function getDue(db: Db, id: number): DueRow {
  const due = db.prepare('SELECT * FROM dues WHERE id = ?').get(id) as DueRow | undefined;
  if (!due) throw new DueError(404, 'Beitrag nicht gefunden');
  return due;
}

export function listDues(db: Db): Due[] {
  const people = db.prepare(`
    SELECT d.person_id, p.name, d.status, d.resolved_at
    FROM due_payments d JOIN persons p ON p.id = d.person_id
    WHERE d.due_id = ? ORDER BY d.status != 'open', p.name COLLATE NOCASE
  `);
  return (db.prepare('SELECT * FROM dues ORDER BY created_at DESC, id DESC').all() as DueRow[])
    .map((due) => ({ ...due, people: people.all(due.id) as DuePerson[] }));
}

/** Trägt Mitglieder ein; wer schon dabei ist, bleibt unverändert. Liefert die neuen. */
export function addPeople(db: Db, dueId: number, personIds: number[]): number[] {
  getDue(db, dueId);
  return db.transaction(() => {
    const exists = db.prepare('SELECT 1 FROM persons WHERE id = ? AND deleted_at IS NULL');
    const insert = db.prepare('INSERT OR IGNORE INTO due_payments (due_id, person_id) VALUES (?, ?)');
    return personIds.filter((id) => {
      if (!exists.get(id)) throw new DueError(404, 'Mindestens ein ausgewähltes Mitglied wurde nicht gefunden');
      return insert.run(dueId, id).changes === 1;
    });
  })();
}

export function createDue(db: Db, input: { title: string; amount_cents: number; due_date: string | null; person_ids: number[] }): number {
  return db.transaction(() => {
    const id = Number(db.prepare('INSERT INTO dues (title, amount_cents, due_date) VALUES (?, ?, ?)')
      .run(input.title, input.amount_cents, input.due_date).lastInsertRowid);
    addPeople(db, id, input.person_ids);
    return id;
  })();
}

export function setDueStatus(db: Db, dueId: number, personId: number, status: DueStatus, byPersonId: number): void {
  const open = status === 'open';
  const changed = db.prepare(`
    UPDATE due_payments SET status = ?, resolved_at = CASE WHEN ? THEN NULL ELSE CURRENT_TIMESTAMP END, resolved_by_person_id = ?
    WHERE due_id = ? AND person_id = ?
  `).run(status, open ? 1 : 0, open ? null : byPersonId, dueId, personId).changes;
  if (!changed) throw new DueError(404, 'Eintrag nicht gefunden');
}

/** Wer noch zahlen muss – höchstens einmal am Tag, damit niemand mit Push überschüttet wird. */
export function takeReminder(db: Db, dueId: number, now = new Date()): number[] {
  const due = getDue(db, dueId);
  const today = now.toISOString().slice(0, 10);
  if (due.reminded_at?.slice(0, 10) === today) throw new DueError(429, 'Heute wurde schon erinnert.');
  const open = db.prepare(`
    SELECT d.person_id FROM due_payments d JOIN persons p ON p.id = d.person_id
    WHERE d.due_id = ? AND d.status = 'open' AND p.deleted_at IS NULL
  `).pluck().all(dueId) as number[];
  if (open.length === 0) throw new DueError(400, 'Es ist nichts mehr offen.');
  db.prepare('UPDATE dues SET reminded_at = ? WHERE id = ?').run(now.toISOString(), dueId);
  return open;
}

export function deleteDue(db: Db, dueId: number): DueRow {
  const due = getDue(db, dueId);
  db.prepare('DELETE FROM dues WHERE id = ?').run(dueId); // Zahlungen gehen per Fremdschlüssel mit.
  return due;
}

/** Eigene Beiträge, offene zuerst; erlassene zählen nicht als Schuld und fehlen. */
export const listOwnDues = (db: Db, personId: number): OwnDue[] => db.prepare(`
  SELECT d.id, d.title, d.amount_cents, d.due_date, x.status, x.resolved_at
  FROM due_payments x JOIN dues d ON d.id = x.due_id
  WHERE x.person_id = ? AND x.status != 'waived'
  ORDER BY x.status != 'open', d.due_date IS NULL, d.due_date, d.id DESC
`).all(personId) as OwnDue[];
