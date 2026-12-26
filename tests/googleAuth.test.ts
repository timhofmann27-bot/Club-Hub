import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { getGoogleConfig, readIdentity, seal, unseal } from '../src/services/googleOAuth.ts';
import { isEmbeddedBrowser } from '../src/lib/googleAuthClient.ts';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const idToken = (claims: object = {}) => jwt.sign({
  iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g-1', nonce: 'n',
  email: 'max@example.com', email_verified: true, name: 'Max', ...claims,
}, 'egal', { expiresIn: '5m' });

test('Google ist nur mit ID und Secret aktiv', () => {
  assert.equal(getGoogleConfig({}), null);
  assert.equal(getGoogleConfig({ GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: ' ' }), null);
  assert.deepEqual(getGoogleConfig({ GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' }), { clientId: 'x', clientSecret: 'y' });
});

test('ID-Token: fremde App, Aussteller, Nonce und Ablauf werden abgelehnt', () => {
  assert.deepEqual(readIdentity(idToken(), CLIENT_ID, 'n'), { sub: 'g-1', email: 'max@example.com', name: 'Max' });
  assert.equal(readIdentity(idToken({ email_verified: false }), CLIENT_ID, 'n').email, null);
  assert.throws(() => readIdentity(idToken({ aud: 'andere-app' }), CLIENT_ID, 'n'), /anderen App/);
  assert.throws(() => readIdentity(idToken({ iss: 'https://evil.example' }), CLIENT_ID, 'n'), /Aussteller/);
  assert.throws(() => readIdentity(idToken(), CLIENT_ID, 'x'), /Nonce/);
  assert.throws(() => readIdentity(idToken(), CLIENT_ID, 'n', Date.now() + 3_600_000), /abgelaufen/);
  assert.throws(() => readIdentity(undefined, CLIENT_ID, 'n'), /fehlt/);
});

test('Ablauf-Cookies gelten nur für ihren Zweck und nie als Sitzung', () => {
  const token = seal({ a: 1 }, 'geheim', 'flow');
  assert.deepEqual(unseal(token, 'geheim', 'flow'), { a: 1 });
  assert.equal(unseal(token, 'geheim', 'signup'), null);
  assert.throws(() => jwt.verify(token, 'geheim'));
});

test('Android-App wird als eingebetteter Browser erkannt', () => {
  assert.equal(isEmbeddedBrowser('Mozilla/5.0 (Linux; Android 15) Chrome/130 ClubHubAndroid/1.0.0'), true);
  assert.equal(isEmbeddedBrowser('Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile Safari/537.36'), false);
});

test('Google-Anmeldung über HTTP', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-google-'));
  process.chdir(dir);
  Object.assign(process.env, {
    ADMIN_PASSWORD: 'TemporaryFixturePassword1!', JWT_SECRET: 'isolated-test-session-secret-not-for-production',
    GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'test-secret',
  });
  const { getTeamDb } = await import('../src/db/index.ts');
  const { DEFAULT_TEAM_ID } = await import('../src/db/teams.ts');
  const { teamContext } = await import('../src/api/session.ts');
  const db = getTeamDb(DEFAULT_TEAM_ID);
  const { importTeamAccounts } = await import('../src/db/accounts.ts');
  const { getAccountsDb } = await import('../src/db/accounts.ts');
  const importAccounts = () => importTeamAccounts(db, DEFAULT_TEAM_ID);
  const { googleAuthRouter } = await import('../src/api/routes/googleAuth.ts');
  const { publicRouter } = await import('../src/api/routes/member.ts');
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');
  const app = express();
  app.use(express.json(), cookieParser(), teamContext);
  app.use('/api/public/auth/google', googleAuthRouter);
  app.use('/api/public', publicRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const realFetch = globalThis.fetch;
  let claims: object = {};
  let exchanged: URLSearchParams | null = null;
  globalThis.fetch = (async (input: any, init?: any) => {
    if (String(input) !== 'https://oauth2.googleapis.com/token') return realFetch(input, init);
    exchanged = init.body;
    return Response.json({ id_token: idToken(claims) });
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
    server.close();
    db.close();
    getAccountsDb().close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Kleiner Browser: merkt sich Cookies, folgt keinen Weiterleitungen. */
  function browser() {
    const jar = new Map<string, string>();
    return async (route: string, method = 'GET', body?: unknown) => {
      const res = await realFetch(`${base}/api/public${route}`, {
        method, redirect: 'manual',
        headers: { 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const c of res.headers.getSetCookie()) {
        const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!;
        if (v) jar.set(k, v); else jar.delete(k);
      }
      const text = await res.text();
      return { status: res.status, location: res.headers.get('location') ?? '', body: text.startsWith('{') ? JSON.parse(text) : text };
    };
  }
  type Browser = ReturnType<typeof browser>;
  async function comeBack(b: Browser, googleUrl: string, sub: string) {
    const url = new URL(googleUrl);
    claims = { sub, nonce: url.searchParams.get('nonce') };
    return b(`/auth/google/callback?code=abc&state=${url.searchParams.get('state')}`);
  }
  const signIn = async (b: Browser, sub: string, query = '') => comeBack(b, (await b(`/auth/google/start${query}`)).location, sub);

  const count = () => (db.prepare('SELECT COUNT(*) c FROM persons').get() as any).c;
  db.prepare("INSERT INTO invites (code, max_uses, used_count) VALUES ('EINLADUNG', 1, 0)").run();

  await t.test('leitet mit PKCE und passender Rücksprung-Adresse zu Google', async () => {
    const url = new URL((await browser()('/auth/google/start')).location);
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'), `${base}/api/public/auth/google/callback`);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  });

  await t.test('falscher state oder fehlendes Cookie wird abgelehnt', async () => {
    const b = browser();
    await b('/auth/google/start');
    assert.equal((await b('/auth/google/callback?code=abc&state=falsch')).location, '/login?google=fehler');
    assert.equal((await browser()('/auth/google/callback?code=abc&state=x')).location, '/login?google=fehler');
  });

  await t.test('unbekanntes Konto kommt nur mit gültigem Code ins Team', async () => {
    const b = browser();
    const before = count();
    assert.equal((await signIn(b, 'neu', '?code=EINLADUNG')).location, '/register?google=1&code=EINLADUNG');
    assert.ok(exchanged?.get('code_verifier'));
    assert.equal(count(), before);
    assert.equal((await b('/check')).status, 401);
    assert.equal((await b('/auth/google/register', 'POST', { code: 'FALSCH', username: 'neuling' })).status, 404);
    assert.equal(count(), before);
    assert.equal((await b('/auth/google/register', 'POST', { code: 'EINLADUNG', username: 'neuling' })).status, 200);
    assert.equal(count(), before + 1);
    assert.equal((await b('/check')).status, 200);
    assert.match(JSON.stringify((await b('/members')).body), /neuling/);
  });

  await t.test('zweite Anmeldung geht direkt; Schlüssel ist verbraucht', async () => {
    const b = browser();
    assert.equal((await signIn(b, 'neu')).location, '/');
    assert.equal((await b('/check')).status, 200);
    const other = browser();
    await signIn(other, 'fremd');
    assert.equal((await other('/auth/google/register', 'POST', { code: 'EINLADUNG', username: 'fremder' })).status, 410);
    // Ohne Code: nur ein Konto, kein Mitglied. Ein Einladungs-Link führt beim nächsten Mal zum Beitritt.
    const before = count();
    assert.equal((await other('/auth/google/register', 'POST', { username: 'fremder' })).body.status, 'account');
    assert.equal(count(), before);
    assert.equal((await other('/check')).status, 401);
    assert.equal((await signIn(browser(), 'fremd', '?code=ABC')).location, '/beitreten/ABC');
  });

  await t.test('gleiche E-Mail verknüpft kein fremdes Konto', async () => {
    db.prepare("INSERT INTO persons (name, username, email, password_hash) VALUES ('Opfer', 'opfer', 'max@example.com', 'x')").run();
    importAccounts();
    assert.match((await signIn(browser(), 'angreifer')).location, /^\/register\?google=1/);
  });

  await t.test('reines Google-Konto: Trennen erst nach dem ersten Passwort, Sitzung bleibt', async () => {
    const b = browser();
    await signIn(b, 'neu');
    assert.deepEqual((await b('/auth/google/status')).body, { enabled: true, linked: true, email: 'max@example.com', hasPassword: false });
    assert.equal((await b('/auth/google/link', 'DELETE')).status, 409);
    const pw = { newPassword: 'Sicher-Passwort-1', confirmPassword: 'Sicher-Passwort-1' };
    assert.equal((await b('/profile', 'PUT', pw)).status, 200);
    assert.equal((await b('/check')).status, 200);
    assert.equal((await b('/profile', 'PUT', pw)).status, 400, 'zweites Mal braucht das aktuelle Passwort');
    assert.equal((await b('/auth/google/link', 'DELETE')).status, 200);
    assert.match((await signIn(browser(), 'neu')).location, /^\/register/);

    // Wieder verknüpfen – und ein zweites Konto darf dasselbe Google-Konto nicht nehmen.
    const { url } = (await b('/auth/google/link', 'POST')).body;
    assert.equal((await comeBack(b, url, 'neu')).location, '/einstellungen?tab=konto&google=verknuepft');
    db.prepare("INSERT INTO persons (name, username, google_id) VALUES ('Zwei', 'zwei', 'zwei')").run();
    importAccounts();
    const second = browser();
    await signIn(second, 'zwei');
    const again = (await second('/auth/google/link', 'POST')).body.url;
    assert.equal((await comeBack(second, again, 'neu')).location, '/einstellungen?tab=konto&google=vergeben');
  });

  await t.test('Registrierung mit Passwort funktioniert weiter', async () => {
    db.prepare("INSERT INTO registration_requests (name, code, status) VALUES ('Erika Muster', 'ANFRAGE', 'approved')").run();
    const b = browser();
    assert.equal((await b('/register', 'POST', { code: 'ANFRAGE', username: 'erika', password: 'Sicher-Passwort-1' })).status, 200);
    assert.equal((await b('/check')).status, 200);
    assert.equal((await b('/register', 'POST', { code: 'ANFRAGE', username: 'erika2', password: 'Sicher-Passwort-1' })).status, 404);
  });
});
