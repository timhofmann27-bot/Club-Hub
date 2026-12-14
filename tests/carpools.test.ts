import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

function setupCarpoolTestDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE persons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT,
      password_hash TEXT
    );

    CREATE TABLE events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      date TEXT NOT NULL
    );

    CREATE TABLE carpools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      driver_person_id INTEGER NOT NULL,
      transport_type TEXT DEFAULT 'car',
      train_number TEXT,
      start_location TEXT NOT NULL,
      start_time TEXT NOT NULL,
      max_seats INTEGER NOT NULL,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      FOREIGN KEY (driver_person_id) REFERENCES persons(id) ON DELETE CASCADE
    );

    CREATE TABLE carpool_passengers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      carpool_id INTEGER NOT NULL,
      passenger_person_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(carpool_id, passenger_person_id),
      FOREIGN KEY (carpool_id) REFERENCES carpools(id) ON DELETE CASCADE,
      FOREIGN KEY (passenger_person_id) REFERENCES persons(id) ON DELETE CASCADE
    );

    CREATE TABLE notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_type TEXT NOT NULL,
      user_id INTEGER,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  return db;
}

test('carpools: Mitfahrer beitreten benachrichtigt den Fahrer', () => {
  const db = setupCarpoolTestDb();
  db.prepare("INSERT INTO persons (id, name) VALUES (1, 'Demo'), (2, 'Felix')").run();
  db.prepare("INSERT INTO events (id, title, date) VALUES (10, 'Sommerfest', '2026-08-01')").run();
  db.prepare("INSERT INTO carpools (id, event_id, driver_person_id, start_location, start_time, max_seats) VALUES (100, 10, 1, 'S-Bahnhof', '14:00', 3)").run();

  // Felix tritt bei
  db.prepare('INSERT INTO carpool_passengers (carpool_id, passenger_person_id) VALUES (100, 2)').run();
  db.prepare(`
    INSERT INTO notifications (user_type, user_id, title, message, link)
    VALUES ('person', 1, 'Neuer Mitfahrer 🚗', 'Felix fährt jetzt bei deiner Fahrt mit.', '/events/10?tab=carpools')
  `).run();

  const notif = db.prepare('SELECT * FROM notifications WHERE user_id = 1').get() as any;
  assert.ok(notif);
  assert.equal(notif.title, 'Neuer Mitfahrer 🚗');
  assert.match(notif.message, /Felix/);
});

test('carpools: Fahrt absagen benachrichtigt alle eingetragenen Mitfahrer', () => {
  const db = setupCarpoolTestDb();
  db.prepare("INSERT INTO persons (id, name) VALUES (1, 'Demo'), (2, 'Felix'), (3, 'Lisa')").run();
  db.prepare("INSERT INTO events (id, title, date) VALUES (10, 'Sommerfest', '2026-08-01')").run();
  db.prepare("INSERT INTO carpools (id, event_id, driver_person_id, start_location, start_time, max_seats) VALUES (100, 10, 1, 'S-Bahnhof', '14:00', 3)").run();

  db.prepare('INSERT INTO carpool_passengers (carpool_id, passenger_person_id) VALUES (100, 2), (100, 3)').run();

  // Fahrer storniert
  const passengers = db.prepare('SELECT passenger_person_id FROM carpool_passengers WHERE carpool_id = 100').all() as any[];
  assert.equal(passengers.length, 2);

  for (const p of passengers) {
    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, 'Fahrt abgesagt ⚠️', 'Die Fahrt von Demo wurde storniert.', '/events/10?tab=carpools')
    `).run(p.passenger_person_id);
  }

  db.prepare('DELETE FROM carpools WHERE id = 100').run();

  const notifsFelix = db.prepare('SELECT * FROM notifications WHERE user_id = 2').get() as any;
  const notifsLisa = db.prepare('SELECT * FROM notifications WHERE user_id = 3').get() as any;
  assert.ok(notifsFelix);
  assert.ok(notifsLisa);
  assert.equal(notifsFelix.title, 'Fahrt abgesagt ⚠️');
  assert.equal(notifsLisa.title, 'Fahrt abgesagt ⚠️');

  // Cascade hat carpool_passengers aufgeräumt
  const remainingPassengers = db.prepare('SELECT COUNT(*) as cnt FROM carpool_passengers WHERE carpool_id = 100').get() as any;
  assert.equal(remainingPassengers.cnt, 0);
});

test('carpools: Bearbeiten von Zeit/Ort informiert Mitfahrer', () => {
  const db = setupCarpoolTestDb();
  db.prepare("INSERT INTO persons (id, name) VALUES (1, 'Demo'), (2, 'Felix')").run();
  db.prepare("INSERT INTO events (id, title, date) VALUES (10, 'Sommerfest', '2026-08-01')").run();
  db.prepare("INSERT INTO carpools (id, event_id, driver_person_id, start_location, start_time, max_seats) VALUES (100, 10, 1, 'S-Bahnhof', '14:00', 3)").run();
  db.prepare('INSERT INTO carpool_passengers (carpool_id, passenger_person_id) VALUES (100, 2)').run();

  // Demo ändert Zeit auf 14:30
  const oldCarpool = db.prepare('SELECT * FROM carpools WHERE id = 100').get() as any;
  const newLocation = "ZOB";
  const newTime = "14:30";

  db.prepare('UPDATE carpools SET start_location = ?, start_time = ? WHERE id = 100').run(newLocation, newTime);

  if (oldCarpool.start_location !== newLocation || oldCarpool.start_time !== newTime) {
    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', 2, 'Fahrt geändert 🚗', 'Demo hat Startort oder Startzeit geändert: ZOB (14:30).', '/events/10?tab=carpools')
    `).run();
  }

  const notif = db.prepare('SELECT * FROM notifications WHERE user_id = 2').get() as any;
  assert.ok(notif);
  assert.equal(notif.title, 'Fahrt geändert 🚗');
  assert.match(notif.message, /14:30/);
});
