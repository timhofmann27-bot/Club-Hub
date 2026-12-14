import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  buildLoginRateLimitKey,
  buildTwoFactorRateLimitKey,
  canonicalizeLoginIdentifier,
  normalizeLoginIdentifier,
  resolvePreferredLoginMode,
} from '../src/lib/authIdentifiers.ts';
import {
  findAdminForLogin,
  findPersonForLogin,
  isAdminLoginIdentifierAvailable,
  isPersonLoginIdentifierAvailable,
} from '../src/lib/loginLookup.ts';
import {
  loginSchema,
  personSchema,
  profileUpdateSchema,
  registerWithCodeSchema,
  settingsSchema,
  setupProfileSchema,
} from '../src/api/schemas.ts';

test('normalizeLoginIdentifier removes accidental surrounding whitespace', () => {
  assert.equal(normalizeLoginIdentifier('  Führer \t'), 'Führer');
});

test('normalizeLoginIdentifier normalizes equivalent unicode input', () => {
  assert.equal(normalizeLoginIdentifier('Ｄｅｍｏ.Konto'), 'Demo.Konto');
});

test('canonical login identifiers use Unicode-aware case normalization', () => {
  assert.equal(canonicalizeLoginIdentifier('  ÄGİS  '), canonicalizeLoginIdentifier('ägİs'));
  assert.equal(
    buildLoginRateLimitKey('127.0.0.1', '  ＴÄST  '),
    buildLoginRateLimitKey('127.0.0.1', 'täst'),
  );
});

test('normalizeLoginIdentifier preserves meaningful spaces inside names', () => {
  assert.equal(normalizeLoginIdentifier('Max  Mustermann'), 'Max  Mustermann');
});

test('login schema trims the identifier but never alters password whitespace', () => {
  const parsed = loginSchema.parse({ username: '  Demo.Konto  ', password: ' secret ' });
  assert.deepEqual(parsed, { username: 'Demo.Konto', password: ' secret ' });
  assert.equal(loginSchema.safeParse({ username: '   ', password: 'secret' }).success, false);
});

test('new usernames are validated after normalization', () => {
  assert.equal(setupProfileSchema.safeParse({ username: ' a ', password: '12345678' }).success, false);
});

test('all username schemas reject NFKC expansion beyond 50 characters', () => {
  const expandsPastLimit = 'ﷺ'.repeat(3);
  assert.equal(expandsPastLimit.length < 50, true);
  assert.equal(normalizeLoginIdentifier(expandsPastLimit).length > 50, true);

  assert.equal(loginSchema.safeParse({ username: expandsPastLimit, password: 'secret' }).success, false);
  assert.equal(personSchema.safeParse({ name: 'Name', username: expandsPastLimit }).success, false);
  assert.equal(settingsSchema.safeParse({ username: expandsPastLimit }).success, false);
  assert.equal(setupProfileSchema.safeParse({ username: expandsPastLimit, password: '12345678' }).success, false);
  assert.equal(profileUpdateSchema.safeParse({ username: expandsPastLimit }).success, false);
  assert.equal(registerWithCodeSchema.safeParse({ code: 'code', username: expandsPastLimit, password: '12345678' }).success, false);
});

test('preferred login mode only accepts the two supported account types', () => {
  assert.equal(resolvePreferredLoginMode('admin'), 'admin');
  assert.equal(resolvePreferredLoginMode('member'), 'member');
  assert.equal(resolvePreferredLoginMode('broken'), 'member');
  assert.equal(resolvePreferredLoginMode(null), 'member');
});

test('2FA rate-limit keys are stable per temporary session and distinct from password keys', () => {
  const token = 'CaseSensitive.TempToken.Value';
  assert.equal(buildTwoFactorRateLimitKey('127.0.0.1', token), buildTwoFactorRateLimitKey('127.0.0.1', token));
  assert.notEqual(buildTwoFactorRateLimitKey('127.0.0.1', token), buildTwoFactorRateLimitKey('127.0.0.1', token.toLowerCase()));
  assert.notEqual(buildTwoFactorRateLimitKey('127.0.0.1', token), buildLoginRateLimitKey('127.0.0.1', token));
});

test('admin lookup tolerates legacy whitespace and letter case', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE admin_users (id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT)');
  db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run('Führer ', 'hash');

  const user = findAdminForLogin(db, '  führer ') as { id: number } | undefined;
  assert.equal(user?.id, 1);
  db.close();
});

test('admin lookup handles Unicode case and fails closed on canonical collisions', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE admin_users (id INTEGER PRIMARY KEY, username TEXT, password_hash TEXT)');
  db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run('ÄGİS', 'hash');

  assert.equal((findAdminForLogin(db, 'ägİs') as { id: number } | undefined)?.id, 1);

  db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run('  ägİs ', 'hash');
  assert.equal(findAdminForLogin(db, 'ÄGİS'), undefined);
  db.close();
});

test('member lookup accepts username or display name without surrounding whitespace', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE persons (id INTEGER PRIMARY KEY, username TEXT, name TEXT, password_hash TEXT)');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run('derkleine ', 'Der Kleine ', 'hash');

  assert.equal((findPersonForLogin(db, 'DERKLEINE') as { id: number } | undefined)?.id, 1);
  assert.equal((findPersonForLogin(db, ' der kleine ') as { id: number } | undefined)?.id, 1);
  db.close();
});

test('member username takes precedence over display-name fallback', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE persons (id INTEGER PRIMARY KEY, username TEXT, name TEXT, password_hash TEXT)');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run('TÄST', 'First', 'hash');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run('other', 'täst', 'hash');

  assert.equal((findPersonForLogin(db, ' täst ') as { id: number } | undefined)?.id, 1);
  db.close();
});

test('member lookup fails closed on username and display-name collisions', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE persons (id INTEGER PRIMARY KEY, username TEXT, name TEXT, password_hash TEXT)');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run('Alice', 'First', 'hash');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run(' ａｌｉｃｅ ', 'Second', 'hash');
  assert.equal(findPersonForLogin(db, 'ALICE'), undefined);

  db.exec('DELETE FROM persons');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run('one', 'Müller', 'hash');
  db.prepare('INSERT INTO persons (username, name, password_hash) VALUES (?, ?, ?)').run('two', ' MÜLLER ', 'hash');
  assert.equal(findPersonForLogin(db, 'müller'), undefined);
  db.close();
});

test('canonical identifier availability prevents future login collisions', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE admin_users (id INTEGER PRIMARY KEY, username TEXT)');
  db.exec('CREATE TABLE persons (id INTEGER PRIMARY KEY, username TEXT, name TEXT)');
  db.prepare('INSERT INTO admin_users (username) VALUES (?)').run('Ädmin');
  db.prepare('INSERT INTO persons (username, name) VALUES (?, ?)').run('Alice', 'Müller');

  assert.equal(isAdminLoginIdentifierAvailable(db, '  äDMIN '), false);
  assert.equal(isAdminLoginIdentifierAvailable(db, '  äDMIN ', 1), true);
  assert.equal(isPersonLoginIdentifierAvailable(db, 'ＡＬＩＣＥ'), false);
  assert.equal(isPersonLoginIdentifierAvailable(db, 'müller'), false);
  assert.equal(isPersonLoginIdentifierAvailable(db, 'alice', 1), true);
  db.close();
});
