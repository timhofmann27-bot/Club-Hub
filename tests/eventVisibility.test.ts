import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import { once } from 'node:events';
import {
  registerAdminEventVisibility,
  eventVisibleTo,
  visibilityParams,
  visibleEventPredicate,
  viewerForAdmin,
  viewerForPerson,
} from '../src/api/eventVisibility.ts';

function createDatabase() {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE admin_users (
      id INTEGER PRIMARY KEY,
      person_id INTEGER
    );
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      created_by_admin_id INTEGER,
      created_by_person_id INTEGER
    );
    CREATE TABLE invitees (
      id INTEGER PRIMARY KEY,
      event_id INTEGER NOT NULL,
      person_id INTEGER
    );
    INSERT INTO admin_users (id, person_id) VALUES (1, 10), (2, 20);
    INSERT INTO events (id, title, created_by_admin_id, created_by_person_id) VALUES
      (1, 'Alt', NULL, NULL),
      (2, 'Neu ohne Gäste', 1, 10),
      (3, 'Neu mit Gast', 1, 10);
    INSERT INTO invitees (id, event_id, person_id) VALUES (1, 3, 20);
  `);
  return database;
}

function visibleIds(database: Database.Database, viewer: { adminId: number | null; personId: number | null }) {
  const sql = `SELECT id FROM events e WHERE ${visibleEventPredicate('e')} ORDER BY id`;
  return (database.prepare(sql).all(...visibilityParams(viewer)) as { id: number }[]).map((row) => row.id);
}

test('alte Events ohne Ersteller bleiben für jeden sichtbar', () => {
  const database = createDatabase();
  const stranger = viewerForAdmin(database, 2);
  assert.equal(eventVisibleTo(database, 1, stranger), true);
  assert.deepEqual(visibleIds(database, stranger), [1, 3]);
});

test('neues Event ohne Einladung sieht nur der Ersteller', () => {
  const database = createDatabase();
  const creator = viewerForAdmin(database, 1);
  const otherAdmin = viewerForAdmin(database, 2);
  const outsider = viewerForPerson(database, 99);
  assert.equal(eventVisibleTo(database, 2, creator), true);
  assert.equal(eventVisibleTo(database, 2, otherAdmin), false);
  assert.equal(eventVisibleTo(database, 2, outsider), false);
  assert.deepEqual(visibleIds(database, creator), [1, 2, 3]);
});

test('eingeladene Person sieht das Event, ein nicht eingeladener Admin nicht', () => {
  const database = createDatabase();
  const invitedAdmin = viewerForPerson(database, 20);
  const creator = viewerForPerson(database, 10);
  assert.equal(eventVisibleTo(database, 3, invitedAdmin), true);
  assert.equal(eventVisibleTo(database, 3, creator), true);
  assert.equal(visibleIds(database, invitedAdmin).includes(2), false);
  assert.equal(visibleIds(database, invitedAdmin).includes(3), true);
});

test('private Admin-Events bleiben bei Großschreibung und kodierten IDs geschützt', async () => {
  const database = createDatabase();
  const app = express();
  const router = express.Router();
  router.use((req: any, _res, next) => {
    req.admin = { id: Number(req.headers['x-test-admin'] || 2) };
    next();
  });
  registerAdminEventVisibility(router, database);
  router.all('/events/:id', (_req, res) => res.json({ reached: true }));
  router.all('/events/:eventId/guest-link', (_req, res) => res.json({ reached: true }));
  router.get('/events/suggestions/list', (_req, res) => res.json([]));
  app.use('/api/admin', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  try {
    for (const path of ['/events/2', '/Events/2', '/events/%32', '/EVENTS/%32/guest-link']) {
      for (const method of ['GET', 'POST']) {
        const denied = await fetch(`http://127.0.0.1:${port}/api/admin${path}`, { method });
        assert.equal(denied.status, 404, `${method} ${path}: fremder Admin`);
        const allowed = await fetch(`http://127.0.0.1:${port}/api/admin${path}`, {
          method, headers: { 'x-test-admin': '1' },
        });
        assert.equal(allowed.status, 200, `${method} ${path}: Ersteller`);
      }
    }
    for (const id of ['2e0', '2.0', '2junk', '%202', '%2B2']) {
      const denied = await fetch(`http://127.0.0.1:${port}/api/admin/events/${id}`);
      assert.equal(denied.status, 404, `malformed ID ${id}`);
    }
    const suggestions = await fetch(`http://127.0.0.1:${port}/api/admin/events/suggestions/list`);
    assert.equal(suggestions.status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    database.close();
  }
});
