import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { duePeopleSchema, dueSchema, dueStatusSchema } from '../src/api/schemas.ts';
import {
  addPeople,
  createDue,
  deleteDue,
  DueError,
  getDue,
  listDues,
  listOwnDues,
  setDueStatus,
  takeReminder,
} from '../src/services/duesService.ts';

/** Schema wie in src/db/schema.ts (relevante Spalten). */
function createDatabase() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE persons (id INTEGER PRIMARY KEY, name TEXT NOT NULL, deleted_at DATETIME);
    CREATE TABLE dues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      due_date TEXT,
      reminded_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE due_payments (
      due_id INTEGER NOT NULL REFERENCES dues(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'waived')),
      resolved_at DATETIME,
      resolved_by_person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
      PRIMARY KEY (due_id, person_id)
    );
    INSERT INTO persons (id, name, deleted_at) VALUES
      (1, 'Anna', NULL), (2, 'Ben', NULL), (3, 'Clara', NULL), (4, 'Ehemaliges Mitglied', '2026-01-01');
  `);
  return db;
}

test('Schemas: Beitrag, Personen, Status', () => {
  const parsed = dueSchema.parse({
    title: '  Jahresbeitrag 2026 ',
    amount_cents: 2500,
    due_date: '2026-12-31',
    person_ids: [2, 2, 1],
  });
  assert.equal(parsed.title, 'Jahresbeitrag 2026');
  assert.deepEqual([...parsed.person_ids].sort((a, b) => a - b), [1, 2]);
  assert.equal(dueSchema.safeParse({ title: 'Ab', amount_cents: 100, person_ids: [1] }).success, false);
  assert.equal(dueSchema.safeParse({ title: 'Beitrag', amount_cents: 0, person_ids: [1] }).success, false);
  assert.equal(dueSchema.safeParse({ title: 'Beitrag', amount_cents: 1_000_001, person_ids: [1] }).success, false);
  assert.equal(dueSchema.parse({ title: 'Beitrag', amount_cents: 500, person_ids: [1] }).due_date, null);
  assert.equal(dueSchema.safeParse({ title: 'Beitrag', amount_cents: 500, due_date: 'morgen', person_ids: [1] }).success, false);
  assert.equal(duePeopleSchema.safeParse({ person_ids: [] }).success, false);
  assert.equal(dueStatusSchema.safeParse({ status: 'paid' }).success, true);
  assert.equal(dueStatusSchema.safeParse({ status: 'done' }).success, false);
});

test('Beitrag anlegen: Mitglieder, Summe, Liste und eigene Sicht', () => {
  const db = createDatabase();
  const id = createDue(db, { title: 'Jahresbeitrag', amount_cents: 2500, due_date: '2026-12-31', person_ids: [1, 2, 2] });
  assert.equal(getDue(db, id).title, 'Jahresbeitrag');
  const due = listDues(db)[0];
  assert.equal(due.amount_cents, 2500);
  assert.equal(due.due_date, '2026-12-31');
  assert.deepEqual(due.people.map((p) => [p.name, p.status]), [['Anna', 'open'], ['Ben', 'open']]);

  // Später hinzugefügte Mitglieder: nur neue zählen.
  assert.deepEqual(addPeople(db, id, [2, 3]), [3]);
  assert.equal(addPeople(db, id, [3]).length, 0);
  assert.deepEqual(listDues(db)[0].people.map((p) => p.name), ['Anna', 'Ben', 'Clara']);

  // Gelöschte oder unbekannte Personen werden abgelehnt – nichts wird halb eingetragen.
  assert.throws(() => addPeople(db, id, [4]), (e: any) => e instanceof DueError && e.status === 404);
  assert.throws(() => addPeople(db, 999, [1]), (e: any) => e instanceof DueError && e.status === 404);
});

test('Zahlungsstand: erledigt/bezahlt/erlassen mit Zeitpunkt, wieder offen leert ihn', () => {
  const db = createDatabase();
  const id = createDue(db, { title: 'Fahrtkasse', amount_cents: 1200, due_date: null, person_ids: [1, 2, 3] });

  setDueStatus(db, id, 1, 'paid', 2);
  let first = listDues(db)[0].people.find((p) => p.person_id === 1)!;
  assert.equal(first.status, 'paid');
  assert.ok(first.resolved_at);

  setDueStatus(db, id, 2, 'waived', 1);
  assert.equal(listDues(db)[0].people.find((p) => p.person_id === 2)!.status, 'waived');

  // Offene zuerst, dann erledigte – nach Name.
  assert.deepEqual(listDues(db)[0].people.map((p) => p.name), ['Clara', 'Anna', 'Ben']);

  // Erlassen fehlt in „meine Beiträge“, offen und bezahlt stehen drin.
  assert.deepEqual(listOwnDues(db, 1).map((d) => [d.title, d.status]), [['Fahrtkasse', 'paid']]);
  assert.deepEqual(listOwnDues(db, 2), []);
  assert.deepEqual(listOwnDues(db, 3).map((d) => d.status), ['open']);

  setDueStatus(db, id, 1, 'open', 2);
  first = listDues(db)[0].people.find((p) => p.person_id === 1)!;
  assert.equal(first.status, 'open');
  assert.equal(first.resolved_at, null);

  assert.throws(
    () => setDueStatus(db, id, 99, 'paid', 2),
    (e: any) => e instanceof DueError && e.status === 404,
  );
});

test('Erinnern: nur offene, höchstens einmal pro Tag, Fehler wenn nichts offen', () => {
  const db = createDatabase();
  const id = createDue(db, { title: 'Trainingslager', amount_cents: 5000, due_date: null, person_ids: [1, 2] });

  const morning = new Date('2026-12-26T08:00:00Z');
  assert.deepEqual(takeReminder(db, id, morning), [1, 2]);
  assert.ok(getDue(db, id).reminded_at);
  assert.throws(
    () => takeReminder(db, id, new Date('2026-12-26T20:00:00Z')),
    (e: any) => e instanceof DueError && e.status === 429,
    'gleicher Tag',
  );
  // Nächster Tag: nur wer noch offen ist.
  setDueStatus(db, id, 1, 'paid', 2);
  assert.deepEqual(takeReminder(db, id, new Date('2026-12-27T08:00:00Z')), [2]);

  // Alles erledigt: nichts mehr offen.
  setDueStatus(db, id, 2, 'waived', 1);
  assert.throws(
    () => takeReminder(db, id, new Date('2026-12-28T08:00:00Z')),
    (e: any) => e instanceof DueError && e.status === 400,
  );
  assert.throws(() => takeReminder(db, 999), (e: any) => e instanceof DueError && e.status === 404);
});

test('Beitrag löschen entfernt Zahlungen mit; eigene Beiträge sortieren offene zuerst', () => {
  const db = createDatabase();
  const older = createDue(db, { title: 'Herbstbeitrag', amount_cents: 1000, due_date: '2026-09-01', person_ids: [1] });
  const newer = createDue(db, { title: 'Winterbeitrag', amount_cents: 1500, due_date: '2026-12-01', person_ids: [1] });
  setDueStatus(db, older, 1, 'paid', 2);
  assert.deepEqual(listOwnDues(db, 1).map((d) => d.title), ['Winterbeitrag', 'Herbstbeitrag']);

  const removed = deleteDue(db, newer);
  assert.equal(removed.title, 'Winterbeitrag');
  assert.equal(db.prepare('SELECT COUNT(*) FROM due_payments WHERE due_id = ?').pluck().get(newer), 0);
  assert.deepEqual(listDues(db).map((d) => d.id), [older]);
  assert.throws(() => deleteDue(db, newer), (e: any) => e instanceof DueError && e.status === 404);
});
