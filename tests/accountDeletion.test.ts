import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { deletePersonAccount, AccountDeletionError, DELETED_NAME } from '../src/services/accountDeletion.ts';

function createDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE persons (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE, email TEXT UNIQUE, password_hash TEXT, notes TEXT,
      avatar_url TEXT, google_email TEXT, google_id TEXT, coins INTEGER DEFAULT 0, xp INTEGER DEFAULT 0,
      last_login_reward_date TEXT, equipped_title TEXT, equipped_calling_card TEXT, equipped_theme TEXT,
      equipped_title_item_id TEXT, equipped_calling_card_item_id TEXT, equipped_theme_item_id TEXT, shop_goal_item_id TEXT,
      sync_token TEXT, skill_level TEXT, bio TEXT, interests TEXT, dnd_until TEXT, push_prefs TEXT,
      failed_login_attempts INTEGER DEFAULT 0, locked_until TEXT, deleted_at DATETIME
    );
    CREATE TABLE admin_users (id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT, person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL);
    CREATE TABLE notifications (id INTEGER PRIMARY KEY, user_type TEXT, user_id INTEGER, title TEXT, message TEXT, link TEXT);
    CREATE TABLE push_subscriptions (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE);
    CREATE TABLE coin_transactions (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, ref_person_id INTEGER, amount INTEGER);
    CREATE TABLE xp_awards (person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, reason TEXT, ref_id INTEGER);
    CREATE TABLE strikes (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, reason TEXT);
    CREATE TABLE penalties (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, title TEXT, note TEXT);
    CREATE TABLE board_posts (id INTEGER PRIMARY KEY, author_person_id INTEGER, author_name TEXT, content TEXT);
    CREATE TABLE board_post_comments (id INTEGER PRIMARY KEY, post_id INTEGER, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, author_name TEXT, content TEXT);
    CREATE TABLE event_messages (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, message TEXT);
    CREATE TABLE invitees (id INTEGER PRIMARY KEY, event_id INTEGER, person_id INTEGER, name_snapshot TEXT, comment TEXT);
    CREATE TABLE merch_orders (id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES persons(id) ON DELETE CASCADE, status TEXT, note TEXT);
    INSERT INTO persons (id, name, username, email, password_hash, bio, coins, xp, sync_token)
      VALUES (1, 'Anna Beispiel', 'anna', 'anna@example.org', 'hash', 'Hallo', 500, 300, 'tok'),
             (2, 'Ben Admin', 'ben', NULL, 'hash', NULL, 0, 0, NULL),
             (3, 'Cleo Admin', 'cleo', NULL, 'hash', NULL, 0, 0, NULL);
    INSERT INTO admin_users (id, username, password_hash, person_id) VALUES (10, 'ben', 'h', 2);
    INSERT INTO notifications (user_type, user_id, title) VALUES ('person', 1, 'Hi'), ('person', 2, 'Hi');
    INSERT INTO push_subscriptions (person_id) VALUES (1);
    INSERT INTO coin_transactions (person_id, amount) VALUES (1, 5);
    INSERT INTO strikes (person_id, reason) VALUES (1, 'zu spät');
    INSERT INTO penalties (person_id, title, note) VALUES (1, 'Zu spät', 'Notiz'), (2, 'Zu spät', NULL);
    INSERT INTO board_posts (id, author_person_id, author_name, content) VALUES (1, 1, 'Anna Beispiel', 'Beitrag');
    INSERT INTO board_post_comments (post_id, person_id, author_name, content) VALUES (1, 1, 'Anna Beispiel', 'Kommentar');
    INSERT INTO event_messages (person_id, message) VALUES (1, 'Bin dabei');
    INSERT INTO invitees (event_id, person_id, name_snapshot, comment) VALUES (5, 1, 'Anna Beispiel', 'Komme später');
    INSERT INTO merch_orders (id, person_id, status, note) VALUES (7, 1, 'open', 'L bitte'), (8, 1, 'picked_up', NULL);
  `);
  return db;
}

test('Konto löschen: persönliche Daten weg, Inhalte anonym, offene Bestellung storniert', () => {
  const db = createDb();
  const r = deletePersonAccount(db, 1);
  assert.deepEqual(r, { cancelledOrders: 1, removedAdminAccount: false });

  const p = db.prepare('SELECT * FROM persons WHERE id = 1').get() as any;
  assert.equal(p.name, DELETED_NAME);
  for (const f of ['username', 'email', 'password_hash', 'bio', 'sync_token']) assert.equal(p[f], null, f);
  assert.equal(p.coins, 0);
  assert.ok(p.deleted_at);

  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  assert.equal(count("SELECT COUNT(*) AS n FROM notifications WHERE user_type = 'person' AND user_id = 1"), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM notifications WHERE user_id = 2'), 1, 'fremde Daten bleiben');
  assert.equal(count('SELECT COUNT(*) AS n FROM push_subscriptions'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM coin_transactions'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM strikes'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM penalties WHERE person_id = 1'), 0);
  assert.equal(count('SELECT COUNT(*) AS n FROM penalties WHERE person_id = 2'), 1, 'fremde Strafen bleiben');

  // Inhalte für andere bleiben – anonym
  assert.equal((db.prepare('SELECT author_name FROM board_posts WHERE id = 1').get() as any).author_name, DELETED_NAME);
  assert.equal((db.prepare('SELECT author_name FROM board_post_comments').get() as any).author_name, DELETED_NAME);
  assert.equal(count('SELECT COUNT(*) AS n FROM event_messages'), 1);
  const inv = db.prepare('SELECT name_snapshot, comment FROM invitees').get() as any;
  assert.equal(inv.name_snapshot, DELETED_NAME);
  assert.equal(inv.comment, null);

  assert.equal((db.prepare('SELECT status FROM merch_orders WHERE id = 7').get() as any).status, 'cancelled');
  assert.equal((db.prepare('SELECT status FROM merch_orders WHERE id = 8').get() as any).status, 'picked_up');
  assert.equal(count("SELECT COUNT(*) AS n FROM notifications WHERE user_type = 'admin'"), 1, 'Verwaltung wird informiert');

  assert.throws(() => deletePersonAccount(db, 1), (e: any) => e instanceof AccountDeletionError && e.status === 404);
});

test('Admin kann sich löschen, aber nicht der letzte Admin', () => {
  const db = createDb();
  // Ben ist einziger Admin → abgelehnt, nichts verändert
  assert.throws(() => deletePersonAccount(db, 2), (e: any) => e instanceof AccountDeletionError && e.status === 400);
  assert.equal((db.prepare('SELECT name FROM persons WHERE id = 2').get() as any).name, 'Ben Admin');

  db.exec("INSERT INTO admin_users (id, username, password_hash, person_id) VALUES (11, 'cleo', 'h', 3)");
  const r = deletePersonAccount(db, 2);
  assert.equal(r.removedAdminAccount, true);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM admin_users WHERE id = 10').get() as any).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM admin_users').get() as any).n, 1);
});
