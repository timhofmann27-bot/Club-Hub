import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  buildLoginRateLimitKey,
  buildTwoFactorRateLimitKey,
  canonicalizeLoginIdentifier,
  normalizeLoginIdentifier,
} from '../src/lib/authIdentifiers.ts';
import {
  isPersonLoginIdentifierAvailable,
} from '../src/lib/loginLookup.ts';
import {
  loginSchema,
  personSchema,
  profileUpdateSchema,
  registerWithCodeSchema,
  accountSettingsSchema,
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
  assert.equal(accountSettingsSchema.safeParse({ username: expandsPastLimit }).success, false);
  assert.equal(setupProfileSchema.safeParse({ username: expandsPastLimit, password: '12345678' }).success, false);
  assert.equal(profileUpdateSchema.safeParse({ username: expandsPastLimit }).success, false);
  assert.equal(registerWithCodeSchema.safeParse({ code: 'code', username: expandsPastLimit, password: '12345678' }).success, false);
});

test('2FA rate-limit keys are stable per temporary session and distinct from password keys', () => {
  const token = 'CaseSensitive.TempToken.Value';
  assert.equal(buildTwoFactorRateLimitKey('127.0.0.1', token), buildTwoFactorRateLimitKey('127.0.0.1', token));
  assert.notEqual(buildTwoFactorRateLimitKey('127.0.0.1', token), buildTwoFactorRateLimitKey('127.0.0.1', token.toLowerCase()));
  assert.notEqual(buildTwoFactorRateLimitKey('127.0.0.1', token), buildLoginRateLimitKey('127.0.0.1', token));
});

test('canonical identifier availability prevents future login collisions', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE persons (id INTEGER PRIMARY KEY, username TEXT, name TEXT)');
  db.prepare('INSERT INTO persons (username, name) VALUES (?, ?)').run('Alice', 'Müller');

  assert.equal(isPersonLoginIdentifierAvailable(db, 'ＡＬＩＣＥ'), false);
  assert.equal(isPersonLoginIdentifierAvailable(db, 'müller'), false);
  assert.equal(isPersonLoginIdentifierAvailable(db, 'alice', 1), true);
  db.close();
});
