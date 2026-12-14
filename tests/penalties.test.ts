import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { issuePenaltySchema, penaltyStatusSchema } from '../src/api/schemas.ts';
import {
  issuePenalties,
  listOwnPenalties,
  listPenalties,
  PenaltyError,
  setPenaltyStatus,
} from '../src/services/penaltyService.ts';

const enc = (v: string) => `enc:${v}`;
const dec = (v: string) => v.replace(/^enc:/, '');

/** Schema wie in src/db/index.ts (relevante Spalten). */
function createDatabase() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE persons (id INTEGER PRIMARY KEY, name TEXT NOT NULL, deleted_at DATETIME);
    CREATE TABLE admin_users (id INTEGER PRIMARY KEY, username TEXT NOT NULL, person_id INTEGER);
    CREATE TABLE events (id INTEGER PRIMARY KEY, title TEXT NOT NULL, created_by_admin_id INTEGER, created_by_person_id INTEGER);
    CREATE TABLE invitees (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, person_id INTEGER);
    CREATE TABLE penalty_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT,
      points INTEGER NOT NULL DEFAULT 1,
      in_kind_penalty TEXT,
      amount_cents INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE penalties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
      catalog_id INTEGER REFERENCES penalty_catalog(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      in_kind_penalty TEXT,
      amount_cents INTEGER,
      note TEXT,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      given_by_admin_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','revoked')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      resolved_by_admin_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL
    );
    INSERT INTO persons (id, name, deleted_at) VALUES (1, 'Anna', NULL), (2, 'Ben', NULL), (3, 'Ehemaliges Mitglied', '2026-01-01');
    INSERT INTO admin_users (id, username) VALUES (9, 'Demo');
    INSERT INTO events (id, title) VALUES (5, 'Sommerfest');
    INSERT INTO penalty_catalog (id, title, in_kind_penalty, is_active) VALUES
      (1, 'Zu spät', 'Kuchen mitbringen', 1),
      (2, 'Alte Regel', NULL, 0);
  `);
  return database;
}

const base = { personIds: [1, 2], catalogId: 1, eventId: 5, note: 'Beim Aufbau', adminId: 9 };

test('Schemas: Pflichtfelder, Dedupe, Notiz-Sanitizing, Status', () => {
  const parsed = issuePenaltySchema.parse({ catalog_id: 1, person_ids: [2, 2, 3], note: ' <b>hi</b> ' });
  assert.deepEqual(parsed.person_ids, [2, 3]);
  assert.equal(parsed.note, 'hi');
  assert.equal(issuePenaltySchema.parse({ catalog_id: 1, person_ids: [1], note: '  ' }).note, null);
  assert.equal(issuePenaltySchema.safeParse({ person_ids: [1] }).success, false);
  assert.equal(issuePenaltySchema.safeParse({ catalog_id: 1, person_ids: [] }).success, false);
  assert.equal(issuePenaltySchema.safeParse({ catalog_id: 1, person_ids: [1], note: 'x'.repeat(301) }).success, false);
  assert.equal(penaltyStatusSchema.safeParse({ status: 'done' }).success, true);
  assert.equal(penaltyStatusSchema.safeParse({ status: 'active' }).success, false);
});

test('Vergabe speichert Snapshot, verschlüsselte Notiz und bleibt bei Katalogänderung gleich', () => {
  const db = createDatabase();
  const result = issuePenalties(db, { ...base, personIds: [1, 2, 1] }, enc);
  assert.equal(result.created, 2);
  assert.equal(result.title, 'Zu spät');
  assert.equal(result.inKindPenalty, 'Kuchen mitbringen');
  assert.deepEqual(result.persons.map((p) => p.name), ['Anna', 'Ben']);

  const rows = db.prepare('SELECT * FROM penalties ORDER BY person_id').all() as any[];
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'Zu spät');
  assert.equal(rows[0].in_kind_penalty, 'Kuchen mitbringen');
  assert.equal(rows[0].note, 'enc:Beim Aufbau');
  assert.equal(rows[0].status, 'open');
  assert.equal(rows[0].event_id, 5);
  assert.equal(rows[0].given_by_admin_id, 9);

  db.prepare("UPDATE penalty_catalog SET title = 'Neu', in_kind_penalty = 'Anders' WHERE id = 1").run();
  const own = listOwnPenalties(db, 1, dec);
  assert.equal(own[0].title, 'Zu spät');
  assert.equal(own[0].note, 'Beim Aufbau');
  assert.equal(own[0].event_title, 'Sommerfest');
});

test('ohne Aktion und Notiz', () => {
  const db = createDatabase();
  issuePenalties(db, { ...base, personIds: [1], eventId: null, note: null }, enc);
  const row = db.prepare('SELECT note, event_id FROM penalties').get() as any;
  assert.deepEqual(row, { note: null, event_id: null });
});

test('Fehler: unbekannter/inaktiver Eintrag, gelöschte/unbekannte Person, unbekannte Aktion, leere Auswahl', () => {
  const db = createDatabase();
  const fails = (input: Partial<typeof base>, status: number) =>
    assert.throws(
      () => issuePenalties(db, { ...base, ...input }, enc),
      (e: unknown) => e instanceof PenaltyError && e.status === status,
    );
  fails({ catalogId: 42 }, 404);
  fails({ catalogId: 2 }, 400);
  fails({ personIds: [1, 3] }, 404);
  fails({ personIds: [77] }, 404);
  fails({ eventId: 99 }, 404);
  fails({ personIds: [] }, 400);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM penalties').get() as any).n, 0, 'nichts halb angelegt');
});

test('Statuswechsel setzt und leert resolved_*', () => {
  const db = createDatabase();
  issuePenalties(db, { ...base, personIds: [1] }, enc);
  const id = (db.prepare('SELECT id FROM penalties').get() as any).id;

  assert.deepEqual(setPenaltyStatus(db, id, 'done', 9), { person_id: 1, title: 'Zu spät' });
  let row = db.prepare('SELECT status, resolved_at, resolved_by_admin_id FROM penalties').get() as any;
  assert.equal(row.status, 'done');
  assert.ok(row.resolved_at);
  assert.equal(row.resolved_by_admin_id, 9);

  setPenaltyStatus(db, id, 'open', 9);
  row = db.prepare('SELECT status, resolved_at, resolved_by_admin_id FROM penalties').get() as any;
  assert.deepEqual(row, { status: 'open', resolved_at: null, resolved_by_admin_id: null });

  assert.throws(() => setPenaltyStatus(db, 999, 'done', 9), (e: unknown) => e instanceof PenaltyError && e.status === 404);
});

test('Listen: Admin filtert nach Status, eigene Liste ohne aufgehobene, gelöschte Konten unsichtbar', () => {
  const db = createDatabase();
  issuePenalties(db, { ...base, personIds: [1] }, enc);
  issuePenalties(db, { ...base, personIds: [1] }, enc);
  issuePenalties(db, { ...base, personIds: [1, 2] }, enc);
  const ids = (db.prepare('SELECT id FROM penalties WHERE person_id = 1 ORDER BY id').all() as any[]).map((r) => r.id);
  setPenaltyStatus(db, ids[0], 'done', 9);
  setPenaltyStatus(db, ids[1], 'revoked', 9);
  db.prepare("INSERT INTO penalties (person_id, title) VALUES (3, 'Alt')").run();

  assert.equal(listPenalties(db, { status: 'open' }, dec).length, 2);
  assert.equal(listPenalties(db, { status: 'done' }, dec).length, 1);
  const all = listPenalties(db, { status: 'all' }, dec);
  assert.equal(all.length, 4);
  assert.equal(all[0].status, 'open', 'offene zuerst');
  assert.ok(all.every((r) => r.person_name !== 'Ehemaliges Mitglied'));

  const own = listOwnPenalties(db, 1, dec);
  assert.deepEqual(own.map((r) => r.status), ['open', 'done']);
});

test('Geldstrafe: Betrag wird als Snapshot mit vergeben', () => {
  const db = createDatabase();
  db.prepare("INSERT INTO penalty_catalog (id, title, in_kind_penalty, amount_cents, is_active) VALUES (3, 'Nicht abgestimmt', NULL, 1000, 1)").run();
  const result = issuePenalties(db, { ...base, personIds: [1], catalogId: 3 }, enc);
  assert.equal(result.amountCents, 1000);
  assert.equal(result.inKindPenalty, null);
  db.prepare('UPDATE penalty_catalog SET amount_cents = 2000 WHERE id = 3').run();
  const own = listOwnPenalties(db, 1, dec);
  assert.equal(own[0].amount_cents, 1000);
  assert.equal(own[0].in_kind_penalty, null);
});

test('private Aktion darf nur von einem sichtberechtigten Admin verknüpft werden', () => {
  const db = createDatabase();
  db.exec(`INSERT INTO admin_users(id, username) VALUES(10, 'Andere');
    INSERT INTO events(id, title, created_by_admin_id) VALUES(6, 'Geheim', 9)`);
  for (const adminId of [10, null]) {
    assert.throws(() => issuePenalties(db, { ...base, eventId: 6, adminId }, enc),
      (e: unknown) => e instanceof PenaltyError && e.status === 404);
  }
  assert.equal((db.prepare('SELECT count(*) AS n FROM penalties').get() as any).n, 0);
  assert.equal(issuePenalties(db, { ...base, eventId: 6 }, enc).created, 2);
});

test('eigene Strafen verbergen private Aktionsdaten bis zur Einladung', () => {
  const db = createDatabase();
  db.exec(`INSERT INTO events(id, title, created_by_admin_id) VALUES(6, 'Geheim', 9)`);
  issuePenalties(db, { ...base, eventId: 6 }, enc);
  const hidden = listOwnPenalties(db, 1, dec)[0];
  assert.equal(hidden.title, 'Zu spät');
  assert.equal(hidden.event_id, null);
  assert.equal(hidden.event_title, null);
  db.exec('INSERT INTO invitees(event_id, person_id) VALUES(6, 1)');
  const visible = listOwnPenalties(db, 1, dec)[0];
  assert.equal(visible.event_id, 6);
  assert.equal(visible.event_title, 'Geheim');
});

test('Admin-Strafenliste gibt private Aktionsdaten nur an berechtigten Betrachter aus', () => {
  const db = createDatabase();
  db.exec(`INSERT INTO admin_users(id, username, person_id) VALUES(10, 'Andere', 2);
    INSERT INTO events(id, title, created_by_admin_id) VALUES(6, 'Geheim', 9)`);
  issuePenalties(db, { ...base, eventId: 6, personIds: [1] }, enc);
  const hidden = listPenalties(db, { status: 'all', adminId: 10 }, dec)[0];
  assert.equal(hidden.event_id, null);
  assert.equal(hidden.event_title, null);
  const creator = listPenalties(db, { status: 'all', adminId: 9 }, dec)[0];
  assert.equal(creator.event_title, 'Geheim');
  db.exec('INSERT INTO invitees(event_id, person_id) VALUES(6, 2)');
  const invited = listPenalties(db, { status: 'all', adminId: 10 }, dec)[0];
  assert.equal(invited.event_title, 'Geheim');
});
