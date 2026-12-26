import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  supportPointInviteSchema,
  supportPointMembersSchema,
  supportPointSchema,
} from '../src/api/schemas.ts';
import {
  addMembersToSupportPoint,
  inviteSupportPointsToEvent,
  removeMemberFromSupportPoint,
  SupportPointInviteError,
} from '../src/api/supportPoints.ts';

function createDatabase() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE persons (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      password_hash TEXT,
      google_id TEXT,
      has_account INTEGER AS (password_hash IS NOT NULL OR google_id IS NOT NULL)
    );
    CREATE TABLE admin_users (
      id INTEGER PRIMARY KEY,
      person_id INTEGER
    );
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL
    );
    CREATE TABLE member_groups (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE person_group_memberships (
      person_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      PRIMARY KEY (person_id, group_id),
      FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES member_groups(id) ON DELETE CASCADE
    );
    CREATE TABLE invitees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      person_id INTEGER,
      name_snapshot TEXT NOT NULL,
      token TEXT UNIQUE NOT NULL,
      UNIQUE(event_id, person_id)
    );
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_type TEXT NOT NULL,
      user_id INTEGER,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT
    );
  `);
  return database;
}

test('Stützpunkt-Schema bereinigt Text und validiert Farbe sowie Pflichtname', () => {
  const parsed = supportPointSchema.parse({
    name: '  Nord <strong>West</strong>  ',
    description: ' <script>alert(1)</script> Treffpunkt ',
    color: '#aBc123',
  });

  assert.deepEqual(parsed, {
    name: 'Nord West',
    description: 'Treffpunkt',
    color: '#aBc123',
  });
  assert.equal(supportPointSchema.safeParse({ name: '<b></b>', color: '#123456' }).success, false);
  assert.equal(supportPointSchema.safeParse({ name: 'Nord', color: 'red' }).success, false);
});

test('Zuordnungs- und Einladungs-Schemas verlangen IDs und deduplizieren sie', () => {
  assert.deepEqual(
    supportPointMembersSchema.parse({ person_ids: [1, 2, 2] }).person_ids,
    [1, 2],
  );
  assert.deepEqual(
    supportPointInviteSchema.parse({ group_ids: [4, 4, 5] }).group_ids,
    [4, 5],
  );
  assert.equal(supportPointMembersSchema.safeParse({ person_ids: [] }).success, false);
  assert.equal(supportPointInviteSchema.safeParse({ group_ids: [0] }).success, false);
});

test('Mitgliedschaften werden atomar, mehrfach möglich und korrekt gezählt verwaltet', () => {
  const database = createDatabase();
  database.exec(`
    INSERT INTO member_groups (id, name) VALUES (10, 'Nord'), (20, 'Süd'), (30, 'West');
    INSERT INTO persons (id, name) VALUES (1, 'Eins'), (2, 'Zwei');
  `);

  assert.deepEqual(addMembersToSupportPoint(database, 10, [1, 2]), { success: true, added: 2 });
  assert.deepEqual(addMembersToSupportPoint(database, 10, [1, 1, 2]), { success: true, added: 0 });
  assert.deepEqual(addMembersToSupportPoint(database, 20, [1]), { success: true, added: 1 });

  assert.throws(
    () => addMembersToSupportPoint(database, 30, [1, 99]),
    (error: unknown) => error instanceof SupportPointInviteError && error.status === 404,
  );
  assert.equal(
    (database.prepare('SELECT COUNT(*) AS count FROM person_group_memberships WHERE group_id = 30').get() as any).count,
    0,
  );

  assert.deepEqual(removeMemberFromSupportPoint(database, 10, 2), { success: true });
  assert.throws(
    () => removeMemberFromSupportPoint(database, 10, 2),
    (error: unknown) => error instanceof SupportPointInviteError && error.status === 404,
  );
  database.close();
});

test('mehrere Stützpunkte werden als deduplizierte Momentaufnahme eingeladen', () => {
  const database = createDatabase();
  database.exec(`
    INSERT INTO events (id, title) VALUES (1, 'Sommerfest');
    INSERT INTO member_groups (id, name) VALUES (10, 'Nord'), (20, 'Süd');
    INSERT INTO persons (id, name, password_hash, google_id) VALUES
      (1, 'Passwort-Mitglied', 'hash', NULL),
      (2, 'Google-Mitglied', NULL, 'google-2'),
      (3, 'Ohne Profil', NULL, NULL),
      (4, 'Admin-Mitglied', 'hash', NULL),
      (5, 'Später hinzugefügt', 'hash', NULL);
    INSERT INTO admin_users (id, person_id) VALUES (1, 4);
    INSERT INTO person_group_memberships (person_id, group_id) VALUES
      (1, 10), (2, 10), (2, 20), (3, 20), (4, 20);
    INSERT INTO invitees (event_id, person_id, name_snapshot, token)
      VALUES (1, 1, 'Passwort-Mitglied', 'existing-token');
  `);

  let tokenNumber = 0;
  const result = inviteSupportPointsToEvent(
    database,
    1,
    [10, 20, 20],
    () => `new-token-${++tokenNumber}`,
  );

  // Ohne App-Konto wird niemand mehr eingeladen (keine öffentlichen
  // Einladungslinks mehr) – „Ohne Profil“ landet nur in no_profile_names.
  assert.deepEqual(result, {
    success: true,
    total: 4,
    count: 2,
    skipped: 1,
    no_profile_names: ['Ohne Profil'],
  });
  assert.equal((database.prepare('SELECT COUNT(*) AS count FROM invitees').get() as any).count, 3);
  assert.equal(database.prepare('SELECT 1 FROM invitees WHERE person_id = 3').get(), undefined);
  assert.equal((database.prepare('SELECT COUNT(*) AS count FROM notifications').get() as any).count, 2);
  assert.ok((database.prepare('SELECT link FROM notifications LIMIT 1').get() as any).link.startsWith('/events/1'));

  database.prepare(
    'INSERT INTO person_group_memberships (person_id, group_id) VALUES (?, ?)',
  ).run(5, 10);
  assert.equal(
    database.prepare('SELECT 1 FROM invitees WHERE event_id = 1 AND person_id = 5').get(),
    undefined,
  );
  database.close();
});

test('leere Stützpunkte liefern ein erfolgreiches Ergebnis ohne Einladungen', () => {
  const database = createDatabase();
  database.exec(`
    INSERT INTO events (id, title) VALUES (1, 'Sommerfest');
    INSERT INTO member_groups (id, name) VALUES (10, 'Leer');
  `);

  assert.deepEqual(inviteSupportPointsToEvent(database, 1, [10]), {
    success: true,
    total: 0,
    count: 0,
    skipped: 0,
    no_profile_names: [],
  });
  database.close();
});

test('unbekannte Events oder Stützpunkte schreiben keine Teil-Daten', () => {
  const database = createDatabase();
  database.exec(`
    INSERT INTO events (id, title) VALUES (1, 'Sommerfest');
    INSERT INTO member_groups (id, name) VALUES (10, 'Nord');
    INSERT INTO persons (id, name, password_hash) VALUES (1, 'Mitglied', 'hash');
    INSERT INTO person_group_memberships (person_id, group_id) VALUES (1, 10);
  `);

  assert.throws(
    () => inviteSupportPointsToEvent(database, 99, [10]),
    (error: unknown) => error instanceof SupportPointInviteError && error.status === 404,
  );
  assert.throws(
    () => inviteSupportPointsToEvent(database, 1, [10, 99]),
    (error: unknown) => error instanceof SupportPointInviteError && error.status === 404,
  );
  assert.equal((database.prepare('SELECT COUNT(*) AS count FROM invitees').get() as any).count, 0);
  database.close();
});

test('ein Fehler innerhalb der Einladung rollt die gesamte Transaktion zurück', () => {
  const database = createDatabase();
  database.exec(`
    INSERT INTO events (id, title) VALUES (1, 'Sommerfest');
    INSERT INTO member_groups (id, name) VALUES (10, 'Nord');
    INSERT INTO persons (id, name, password_hash) VALUES
      (1, 'Eins', 'hash'), (2, 'Zwei', 'hash');
    INSERT INTO person_group_memberships (person_id, group_id) VALUES (1, 10), (2, 10);
  `);

  assert.throws(() => inviteSupportPointsToEvent(database, 1, [10], () => 'same-token'));
  assert.equal((database.prepare('SELECT COUNT(*) AS count FROM invitees').get() as any).count, 0);
  assert.equal((database.prepare('SELECT COUNT(*) AS count FROM notifications').get() as any).count, 0);
  database.close();
});
