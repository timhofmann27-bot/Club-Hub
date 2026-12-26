/**
 * Einladungs-Stufen (Perfektions-Plan J2) — automatisiertes Senden fälliger
 * Stufen mit injizierter In-Memory-DB:
 *  - fällige Stufe (scheduled_at in der Vergangenheit) wird versendet
 *  - zukünftige Stufe bleibt unberührt
 *  - bereits gesendete Stufen werden nicht erneut versendet
 *  - archivierte Events werden übersprungen
 *  - nur Personen mit Profil (password_hash) bekommen eine Notification
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { checkAndSendScheduledInvitationSteps } from '../src/services/invitationStepService.ts';

function createDatabase() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      date TEXT,
      is_archived INTEGER DEFAULT 0
    );
    CREATE TABLE persons (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      password_hash TEXT,
      has_account INTEGER AS (password_hash IS NOT NULL)
    );
    CREATE TABLE invitees (
      id INTEGER PRIMARY KEY,
      event_id INTEGER NOT NULL,
      person_id INTEGER,
      status TEXT DEFAULT 'pending'
    );
    CREATE TABLE event_invitation_steps (
      id INTEGER PRIMARY KEY,
      event_id INTEGER NOT NULL,
      name TEXT,
      message TEXT,
      scheduled_at DATETIME,
      sent_at DATETIME
    );
    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY,
      user_type TEXT NOT NULL,
      user_id INTEGER,
      title TEXT,
      message TEXT,
      link TEXT
    );
  `);
  return database;
}

function seed(database: Database.Database) {
  // Event 1: aktiv, Event 2: archiviert
  database.prepare("INSERT INTO events (id, title, date, is_archived) VALUES (1, 'Stammtisch', '2026-09-01T19:00:00', 0)").run();
  database.prepare("INSERT INTO events (id, title, date, is_archived) VALUES (2, 'Archiviert', '2026-08-01T19:00:00', 1)").run();
  // Personen: 1 mit Profil, 2 ohne Profil
  database.prepare("INSERT INTO persons (id, name, password_hash) VALUES (1, 'Demo', 'hash')").run();
  database.prepare("INSERT INTO persons (id, name, password_hash) VALUES (2, 'Ohne Profil', NULL)").run();
  database.prepare("INSERT INTO invitees (event_id, person_id) VALUES (1, 1)").run();
  database.prepare("INSERT INTO invitees (event_id, person_id) VALUES (1, 2)").run();
}

test('fällige Stufe wird versendet, zukünftige nicht', async () => {
  const database = createDatabase();
  seed(database);
  database.prepare(
    "INSERT INTO event_invitation_steps (id, event_id, name, message, scheduled_at) VALUES (1, 1, 'Erinnerung', 'Morgen ist es so weit!', '2020-01-01T09:00:00')"
  ).run();
  database.prepare(
    "INSERT INTO event_invitation_steps (id, event_id, name, message, scheduled_at) VALUES (2, 1, 'Zukunft', 'Noch nicht fällig', '2999-01-01T09:00:00')"
  ).run();

  const sent: { personId: number; title: string }[] = [];
  const count = await checkAndSendScheduledInvitationSteps({
    db: database,
    send: async (personId, payload) => { sent.push({ personId, title: payload.title }); },
  });

  assert.equal(count, 1, 'genau die fällige Stufe wird gesendet');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'Erinnerung');
  assert.equal(sent[0].personId, 1, 'nur Personen mit Profil werden benachrichtigt');

  const notifs = database.prepare('SELECT * FROM notifications').all() as any[];
  assert.equal(notifs.length, 1);
  assert.equal(notifs[0].user_id, 1);
  assert.equal(notifs[0].title, 'Erinnerung');

  const step1 = database.prepare('SELECT sent_at FROM event_invitation_steps WHERE id = 1').get() as any;
  const step2 = database.prepare('SELECT sent_at FROM event_invitation_steps WHERE id = 2').get() as any;
  assert.ok(step1.sent_at, 'fällige Stufe wird als gesendet markiert');
  assert.equal(step2.sent_at, null, 'zukünftige Stufe bleibt offen');
});

test('bereits gesendete Stufen werden nicht erneut versendet', async () => {
  const database = createDatabase();
  seed(database);
  database.prepare(
    "INSERT INTO event_invitation_steps (id, event_id, name, message, scheduled_at, sent_at) VALUES (1, 1, 'Erinnerung', 'x', '2020-01-01T09:00:00', '2020-01-01T09:00:00')"
  ).run();

  let calls = 0;
  const count = await checkAndSendScheduledInvitationSteps({
    db: database,
    send: async () => { calls++; },
  });

  assert.equal(count, 0);
  assert.equal(calls, 0);
});

test('archivierte Events werden übersprungen', async () => {
  const database = createDatabase();
  seed(database);
  database.prepare(
    "INSERT INTO event_invitation_steps (id, event_id, name, message, scheduled_at) VALUES (1, 2, 'Erinnerung', 'x', '2020-01-01T09:00:00')"
  ).run();

  let calls = 0;
  const count = await checkAndSendScheduledInvitationSteps({
    db: database,
    send: async () => { calls++; },
  });

  assert.equal(count, 0);
  assert.equal(calls, 0);
});

test('mehrere fällige Stufen werden alle versendet und gezählt', async () => {
  const database = createDatabase();
  seed(database);
  database.prepare(
    "INSERT INTO event_invitation_steps (id, event_id, name, message, scheduled_at) VALUES (1, 1, 'Stufe A', 'a', '2020-01-01T09:00:00')"
  ).run();
  database.prepare(
    "INSERT INTO event_invitation_steps (id, event_id, name, message, scheduled_at) VALUES (2, 1, 'Stufe B', 'b', '2020-01-02T09:00:00')"
  ).run();

  const count = await checkAndSendScheduledInvitationSteps({ db: database, send: async () => {} });

  assert.equal(count, 2);
  const notifs = database.prepare('SELECT title FROM notifications ORDER BY id').all() as any[];
  assert.deepEqual(notifs.map(n => n.title), ['Stufe A', 'Stufe B']);
});
