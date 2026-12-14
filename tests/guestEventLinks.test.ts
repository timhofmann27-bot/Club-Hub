import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  GuestLinkError,
  createGuestLink,
  deleteGuest,
  getGuestLinkAdmin,
  respondGuestLink,
  revokeGuestLink,
  rotateGuestLink,
  viewGuestLink,
} from '../src/api/guestEventLinks.ts';

function createDatabase() {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      date TEXT NOT NULL,
      location TEXT NOT NULL,
      meeting_point TEXT
    );
    CREATE TABLE event_guest_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL UNIQUE,
      token TEXT NOT NULL UNIQUE,
      revoked_at DATETIME,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    );
    CREATE TABLE event_guests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id INTEGER NOT NULL,
      event_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('yes', 'no')),
      secret TEXT NOT NULL UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME,
      FOREIGN KEY (link_id) REFERENCES event_guest_links(id) ON DELETE CASCADE,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    );
  `);
  database.prepare(
    `INSERT INTO events (id, title, description, date, location, meeting_point)
     VALUES (1, 'Nachtwanderung', 'intern: nur Stamm', '2026-11-28T18:00:00', 'Waldparkplatz', 'Eiche am Tor')`
  ).run();
  return database;
}

test('unbekannter oder widerrufener Link verrät weder Titel noch Ort', () => {
  const database = createDatabase();
  assert.throws(() => viewGuestLink(database, 'fehlt', []), GuestLinkError);
  try {
    viewGuestLink(database, 'fehlt', []);
  } catch (error) {
    assert.equal((error as GuestLinkError).code, 'not_found');
  }

  const created = createGuestLink(database, 1, 'Demo');
  revokeGuestLink(database, 1);
  assert.throws(() => viewGuestLink(database, created.token, ['a'.repeat(64)]), (error: unknown) => {
    assert.equal((error as GuestLinkError).code, 'not_found');
    assert.equal(JSON.stringify(error).includes('Waldparkplatz'), false);
    assert.equal(JSON.stringify(error).includes('Nachtwanderung'), false);
    return true;
  });
});

test('vor der Zusage nur Titel und Datum, Ort erst bei Ja und nur für denselben Browser', () => {
  const database = createDatabase();
  const { token } = createGuestLink(database, 1, 'Demo');

  const before = viewGuestLink(database, token, []);
  assert.deepEqual(Object.keys(before).sort(), ['date', 'response', 'title']);
  assert.equal(before.title, 'Nachtwanderung');
  assert.equal(before.response, null);
  assert.equal('location' in before, false);
  assert.equal('meeting_point' in before, false);
  assert.equal(JSON.stringify(before).includes('Waldparkplatz'), false);
  assert.equal(JSON.stringify(before).includes('intern: nur Stamm'), false);

  const declined = respondGuestLink(database, token, [], { name: '  <b>Ada</b>  Lovelace  ', status: 'no' });
  assert.equal(declined.view.response?.name, 'Ada Lovelace');
  assert.equal(declined.view.response?.status, 'no');
  assert.equal('location' in declined.view, false);
  assert.equal(JSON.stringify(declined.view).includes('Eiche'), false);

  const rememberedNo = viewGuestLink(database, token, [declined.secret]);
  assert.equal(rememberedNo.response?.status, 'no');
  assert.equal('location' in rememberedNo, false);

  const accepted = respondGuestLink(database, token, [declined.secret], { name: 'Ada Lovelace', status: 'yes' });
  assert.equal(accepted.secret, declined.secret);
  assert.equal(accepted.view.location, 'Waldparkplatz');
  assert.equal(accepted.view.meeting_point, 'Eiche am Tor');
  assert.equal(JSON.stringify(accepted.view).includes('intern: nur Stamm'), false);
  assert.equal(
    (database.prepare('SELECT COUNT(*) AS count FROM event_guests').get() as { count: number }).count,
    1,
  );

  const stranger = viewGuestLink(database, token, []);
  assert.equal('location' in stranger, false);
});

test('neuer Link macht die alte Adresse tot, die gemerkte Zusage gilt auf dem neuen Link', () => {
  const database = createDatabase();
  const first = createGuestLink(database, 1, 'Demo');
  const accepted = respondGuestLink(database, first.token, [], { name: 'Bea', status: 'yes' });
  const rotated = rotateGuestLink(database, 1, 'Demo');

  assert.notEqual(rotated.token, first.token);
  assert.throws(() => viewGuestLink(database, first.token, [accepted.secret]), GuestLinkError);
  const again = viewGuestLink(database, rotated.token, [accepted.secret]);
  assert.equal(again.location, 'Waldparkplatz');
  assert.equal(again.response?.name, 'Bea');
});

test('Admin-Ansicht enthält kein Gast-Geheimnis, Löschen nimmt die Erinnerung', () => {
  const database = createDatabase();
  const { token } = createGuestLink(database, 1, 'Demo');
  const accepted = respondGuestLink(database, token, [], { name: 'Cem', status: 'yes' });
  const admin = getGuestLinkAdmin(database, 1);

  assert.equal(admin.token, token);
  assert.equal(admin.revoked, false);
  assert.equal(admin.guests.length, 1);
  assert.equal(JSON.stringify(admin).includes(accepted.secret), false);
  assert.equal('secret' in admin.guests[0], false);
  const stored = database.prepare('SELECT secret FROM event_guests').get() as { secret: string };
  assert.notEqual(stored.secret, accepted.secret);

  assert.equal(deleteGuest(database, 1, admin.guests[0].id), true);
  const after = viewGuestLink(database, token, [accepted.secret]);
  assert.equal(after.response, null);
  assert.equal('location' in after, false);
});

test('ungültiger Name oder Status legt keine Zeile an', () => {
  const database = createDatabase();
  const { token } = createGuestLink(database, 1, 'Demo');
  assert.throws(() => respondGuestLink(database, token, [], { name: '<b></b>', status: 'yes' }), GuestLinkError);
  assert.throws(() => respondGuestLink(database, token, [], { name: 'Ada', status: 'maybe' }), GuestLinkError);
  assert.equal(
    (database.prepare('SELECT COUNT(*) AS count FROM event_guests').get() as { count: number }).count,
    0,
  );
});
