/**
 * Tages-Überblick (Daily Digest) — testet checkAndSendDailyDigest mit einer
 * injizierten In-Memory-DB:
 *  - Aktiv/Deaktiv-Schalter und Stundenfenster
 *  - Einmal-pro-Tag-Guard
 *  - „Aktionen heute", „Offene Rückmeldungen", „Offene Terminabstimmungen"
 *  - Regression: Umfrage zählt nur als offen, wenn bei KEINER Option
 *    abgestimmt wurde (früher pro Option geprüft → falsche Zählung)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { checkAndSendDailyDigest } from '../src/services/dailyDigestService.ts';

function createDatabase() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE persons (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      password_hash TEXT,
      has_account INTEGER AS (password_hash IS NOT NULL),
      google_id TEXT
    );
    CREATE TABLE push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL
    );
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      date TEXT,
      is_archived INTEGER DEFAULT 0
    );
    CREATE TABLE invitees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      person_id INTEGER,
      name_snapshot TEXT NOT NULL,
      token TEXT UNIQUE NOT NULL,
      status TEXT,
      UNIQUE(event_id, person_id)
    );
    CREATE TABLE date_polls (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      is_closed INTEGER DEFAULT 0
    );
    CREATE TABLE date_poll_options (
      id INTEGER PRIMARY KEY,
      poll_id INTEGER NOT NULL,
      proposed_date TEXT NOT NULL,
      FOREIGN KEY (poll_id) REFERENCES date_polls(id) ON DELETE CASCADE
    );
    CREATE TABLE date_poll_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      option_id INTEGER NOT NULL,
      person_id INTEGER NOT NULL,
      vote_status TEXT DEFAULT 'pending',
      UNIQUE(option_id, person_id),
      FOREIGN KEY (option_id) REFERENCES date_poll_options(id) ON DELETE CASCADE,
      FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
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

function localToday(): string {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

function digestNow(): Date {
  // Stunde 7 Uhr — passend zum Default daily_digest_hour=7
  const now = new Date();
  now.setHours(7, 30, 0, 0);
  return now;
}

interface DigestHarness {
  database: Database.Database;
  sent: { personId: number; payload: { title: string; body: string; url?: string } }[];
}

function harness(database: Database.Database): DigestHarness {
  const sent: DigestHarness['sent'] = [];
  return {
    database,
    sent,
  };
}

test('Digest: deaktiviert → kein Versand, kein Guard geschrieben', async () => {
  const database = createDatabase();
  database.prepare(`INSERT INTO system_settings (key, value) VALUES ('daily_digest_enabled', '0')`).run();
  database.prepare(`INSERT INTO system_settings (key, value) VALUES ('daily_digest_hour', '7')`).run();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 0);
  assert.equal(
    database.prepare("SELECT value FROM system_settings WHERE key = 'last_daily_digest_date'").get(),
    undefined,
  );
  database.close();
});

test('Digest: falsche Stunde → kein Versand', async () => {
  const database = createDatabase();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();

  const h = harness(database);
  const now = digestNow();
  now.setHours(15, 0, 0, 0);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now });

  assert.equal(h.sent.length, 0);
  database.close();
});

test('Digest: bereits heute gesendet → kein erneuter Versand', async () => {
  const database = createDatabase();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();
  database.prepare(`INSERT INTO system_settings (key, value) VALUES ('last_daily_digest_date', ?)`)
    .run(digestNow().toISOString().slice(0, 10));

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 0);
  database.close();
});

test('Digest: Aktion heute → Push mit Heute-Zeile', async () => {
  const database = createDatabase();
  const today = localToday();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();
  database.prepare(`INSERT INTO events (id, title, date, is_archived) VALUES (10, 'Nachtwanderung', ?, 0)`).run(`${today}T18:00:00`);
  database.prepare(`INSERT INTO invitees (event_id, person_id, name_snapshot, token, status)
    VALUES (10, 1, 'Anna', 'tok-a', 'yes')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].personId, 1);
  assert.ok(h.sent[0].payload.body.includes('Heute:'), `Body enthält Heute: → ${h.sent[0].payload.body}`);
  assert.ok(h.sent[0].payload.body.includes('Nachtwanderung'), `Body enthält Titel → ${h.sent[0].payload.body}`);
  assert.equal(h.sent[0].payload.url, '/dashboard');
  // In-App-Notiz wird parallel angelegt
  assert.equal((database.prepare('SELECT COUNT(*) AS count FROM notifications').get() as any).count, 1);
  database.close();
});

test('Digest: archivierte Aktionen heute zählen nicht', async () => {
  const database = createDatabase();
  const today = localToday();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();
  database.prepare(`INSERT INTO events (id, title, date, is_archived) VALUES (10, 'Abgesagt', ?, 1)`).run(`${today}T18:00:00`);
  database.prepare(`INSERT INTO invitees (event_id, person_id, name_snapshot, token, status)
    VALUES (10, 1, 'Anna', 'tok-a', 'yes')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 0);
  database.close();
});

test('Digest: offene Rückmeldungen werden gezählt', async () => {
  const database = createDatabase();
  const today = localToday();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();
  // Zwei künftige Events mit offener Rückmeldung, eines bereits beantwortet
  database.prepare(`INSERT INTO events (id, title, date, is_archived) VALUES
    (10, 'Zukunft A', '2999-01-01T10:00:00', 0),
    (11, 'Zukunft B', '2999-01-02T10:00:00', 0),
    (12, 'Heute beantwortet', ?, 0)`).run(`${today}T10:00:00`);
  database.prepare(`INSERT INTO invitees (event_id, person_id, name_snapshot, token, status) VALUES
    (10, 1, 'Anna', 'tok-a', 'pending'),
    (11, 1, 'Anna', 'tok-b', NULL),
    (12, 1, 'Anna', 'tok-c', 'yes')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 1);
  assert.ok(h.sent[0].payload.body.includes('Offene Rückmeldungen: 2'), `→ ${h.sent[0].payload.body}`);
  database.close();
});

test('Digest: Umfrage zählt nur als offen, wenn bei KEINER Option abgestimmt wurde', async () => {
  const database = createDatabase();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();
  // Umfrage A: Person hat bei Option 1 von 2 abgestimmt → erledigt (Regression!)
  // Umfrage B: Person hat gar nicht abgestimmt → offen
  // Umfrage C: geschlossen → zählt nicht
  database.prepare(`INSERT INTO date_polls (id, title, is_closed) VALUES
    (1, 'Termin A', 0), (2, 'Termin B', 0), (3, 'Termin C', 1)`).run();
  database.prepare(`INSERT INTO date_poll_options (id, poll_id, proposed_date) VALUES
    (1, 1, '2999-03-01T10:00:00'), (2, 1, '2999-03-02T10:00:00'),
    (3, 2, '2999-03-03T10:00:00'),
    (4, 3, '2999-03-04T10:00:00')`).run();
  database.prepare(`INSERT INTO date_poll_votes (option_id, person_id, vote_status) VALUES (1, 1, 'yes')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 1);
  assert.ok(h.sent[0].payload.body.includes('Offene Terminabstimmungen: 1'), `→ ${h.sent[0].payload.body}`);
  assert.ok(!h.sent[0].payload.body.includes('Termin A'), 'Abgestimmte Umfrage darf nicht als offen zählen');
  database.close();
});

test('Digest: ohne Push-Abonnement → kein Versand', async () => {
  const database = createDatabase();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 0);
  // Guard wird trotzdem gesetzt — es soll nur einmal pro Tag geprüft werden
  assert.equal(
    (database.prepare("SELECT value FROM system_settings WHERE key = 'last_daily_digest_date'").get() as any).value,
    digestNow().toISOString().slice(0, 10),
  );
  database.close();
});

test('Digest: nichts ansteht → kein Push, aber Guard gesetzt', async () => {
  const database = createDatabase();
  database.prepare(`INSERT INTO persons (id, name, password_hash) VALUES (1, 'Anna', 'hash')`).run();
  database.prepare(`INSERT INTO push_subscriptions (person_id, endpoint, p256dh, auth)
    VALUES (1, 'https://push.example/a', 'k1', 'k2')`).run();

  const h = harness(database);
  await checkAndSendDailyDigest({ db: database, send: async (personId, payload) => h.sent.push({ personId, payload }), now: digestNow() });

  assert.equal(h.sent.length, 0);
  assert.equal(
    (database.prepare("SELECT value FROM system_settings WHERE key = 'last_daily_digest_date'").get() as any).value,
    digestNow().toISOString().slice(0, 10),
  );
  database.close();
});
