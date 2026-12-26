import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { buildApiRateLimitKey, isUserRateLimitKey, API_RATE_LIMIT_USER_MAX, API_RATE_LIMIT_ANON_MAX } from '../src/lib/apiRateLimit.ts';

const SECRET = 'test-secret-for-rate-limit';
const sign = (payload: object, opts: jwt.SignOptions = { expiresIn: '10m' }) => jwt.sign(payload, SECRET, opts);

test('gültiges Admin-Cookie → Schlüssel pro Admin', () => {
  const key = buildApiRateLimitKey({ ip: '1.2.3.4', cookies: { vereinsrunde_admin_token: sign({ id: 7, username: 'a', v: 1 }) } }, SECRET);
  assert.equal(key, 'admin:7');
  assert.ok(isUserRateLimitKey(key));
});

test('gültiges Personen-Cookie → Schlüssel pro Person', () => {
  const key = buildApiRateLimitKey({ ip: '1.2.3.4', cookies: { vereinsrunde_person_token: sign({ id: 42, name: 'x', type: 'person' }) } }, SECRET);
  assert.equal(key, 'person:42');
});

test('Sitzung des gemeinsamen Kontos → Schlüssel pro Konto', () => {
  const key = buildApiRateLimitKey({ ip: '1.2.3.4', cookies: { club_hub_session: sign({ type: 'account', aid: 9 }) } }, SECRET);
  assert.equal(key, 'account:9');
  assert.ok(isUserRateLimitKey(key));
});

test('Bearer-Token wird ebenfalls erkannt', () => {
  const key = buildApiRateLimitKey({ ip: '1.2.3.4', headers: { authorization: `Bearer ${sign({ id: 5, type: 'person' })}` } }, SECRET);
  assert.equal(key, 'person:5');
});

test('zwei Mitglieder hinter derselben IP zählen getrennt', () => {
  const a = buildApiRateLimitKey({ ip: '10.0.0.1', cookies: { vereinsrunde_person_token: sign({ id: 1, type: 'person' }) } }, SECRET);
  const b = buildApiRateLimitKey({ ip: '10.0.0.1', cookies: { vereinsrunde_person_token: sign({ id: 2, type: 'person' }) } }, SECRET);
  assert.notEqual(a, b);
});

test('gefälschtes Token → IP-Schlüssel (kein eigenes Budget erschleichen)', () => {
  const forged = jwt.sign({ id: 1, type: 'person' }, 'falsches-secret');
  const key = buildApiRateLimitKey({ ip: '9.9.9.9', cookies: { vereinsrunde_person_token: forged } }, SECRET);
  assert.equal(key, 'ip:9.9.9.9');
  assert.ok(!isUserRateLimitKey(key));
});

test('abgelaufenes Token → IP-Schlüssel', () => {
  const expired = sign({ id: 1, type: 'person' }, { expiresIn: -10 });
  assert.equal(buildApiRateLimitKey({ ip: '9.9.9.9', cookies: { vereinsrunde_person_token: expired } }, SECRET), 'ip:9.9.9.9');
});

test('ohne Token → IP-Schlüssel; Token ohne gültige id → IP-Schlüssel', () => {
  assert.equal(buildApiRateLimitKey({ ip: '8.8.8.8' }, SECRET), 'ip:8.8.8.8');
  assert.equal(buildApiRateLimitKey({ ip: '8.8.8.8', cookies: { vereinsrunde_admin_token: sign({ username: 'x' }) } }, SECRET), 'ip:8.8.8.8');
});

test('angemeldete Nutzer haben mehr Budget als anonyme', () => {
  assert.ok(API_RATE_LIMIT_USER_MAX > API_RATE_LIMIT_ANON_MAX);
});
