import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PW = 'Sicher-Passwort-1';

test('Erst Konto, dann Team', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-join-'));
  process.chdir(dir);
  Object.assign(process.env, { ADMIN_USERNAME: 'chef', ADMIN_PASSWORD: PW, JWT_SECRET: 'isolated-test-session-secret-not-for-production' });
  const { getTeamDb } = await import('../src/db/index.ts');
  const { getAccountsDb } = await import('../src/db/accounts.ts');
  const { apiRouter } = await import('../src/api/index.ts');
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');
  const team = getTeamDb('1');
  const accounts = getAccountsDb();
  const app = express();
  app.use(express.json(), cookieParser());
  app.use('/api', apiRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(() => {
    server.close();
    team.close();
    accounts.close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function browser() {
    const jar = new Map<string, string>();
    return async (route: string, method = 'GET', body?: unknown) => {
      const base = `http://127.0.0.1:${(server.address() as any).port}`;
      const res = await fetch(`${base}/api${route}`, {
        method, headers: { 'Content-Type': 'application/json', Origin: base, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const c of res.headers.getSetCookie()) {
        const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!;
        if (v) jar.set(k, v); else jar.delete(k);
      }
      const text = await res.text();
      return { status: res.status, body: /^[{[]/.test(text) ? JSON.parse(text) : text as any };
    };
  }
  const newAccount = async (username: string, name = username, code?: string) => {
    const b = browser();
    const res = await b('/public/register', 'POST', { username, name, password: PW, code });
    return { b, res };
  };
  const chef = browser();
  assert.equal((await chef('/auth/login', 'POST', { username: 'chef', password: PW })).body.hasTeam, true);
  const invite = async (extra: object = {}) => (await chef('/auth/invite', 'POST', { maxUses: 5, ...extra })).body as { id: number; code: string };
  const personCount = () => team.prepare('SELECT COUNT(*) FROM persons').pluck().get() as number;
  const used = (id: number) => team.prepare('SELECT used_count FROM invites WHERE id = ?').pluck().get(id);

  await t.test('Konto ohne Team sieht nichts vom Team', async () => {
    const before = personCount();
    const { b, res } = await newAccount('mia', 'Mia Muster');
    assert.deepEqual(res.body, { success: true, status: 'account' });
    assert.equal(personCount(), before);
    assert.deepEqual((await b('/auth/check')).body, { user: null, account: { username: 'mia', name: 'Mia Muster', hasPassword: true, joinRequest: null, mayCreateTeam: false } });
    for (const route of ['/public/check', '/public/dashboard', '/public/members', '/public/profile', '/auth/account', '/auth/invites', '/admin/persons', '/admin/join-requests', '/calendar/events', '/public/merch/orders']) {
      assert.equal((await b(route)).status, 401, route);
    }
    const again = await browser()('/auth/login', 'POST', { username: 'mia', password: PW });
    assert.equal(again.status, 200);
    assert.equal(again.body.hasTeam, false);
    assert.equal((await newAccount('MIA')).res.status, 409);
  });

  await t.test('Link: Vorschau, beitreten, danach Mitglied', async () => {
    const saved = await chef('/admin/system-settings', 'POST', { team_name: ' FC Musterstadt ' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const { id, code } = await invite();
    assert.match(code, /^[2-9A-HJKMNP-Z]{8}$/);
    assert.deepEqual((await browser()(`/public/join/${code}`)).body, { teamName: 'FC Musterstadt', needsApproval: false });
    assert.equal((await browser()('/public/join', 'POST', { code })).status, 401);
    const b = browser();
    await b('/auth/login', 'POST', { username: 'mia', password: PW });
    // Abgetippt: Kleinbuchstaben, Strich und Leerzeichen sind egal.
    const typed = ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `;
    assert.deepEqual((await b('/public/join', 'POST', { code: typed })).body, { status: 'joined', team: '1' });
    assert.equal((await b('/auth/check')).body.user.role, 'member');
    assert.equal((await b('/public/profile')).body.name, 'Mia Muster');
    assert.equal((await b('/public/join', 'POST', { code })).status, 409);
    assert.equal(used(id), 1);
    assert.equal((await b('/auth/account', 'DELETE', { password: PW, confirm: 'LÖSCHEN' })).status, 409, 'Mitglieder löschen über das Profil');
    assert.equal((await browser()('/auth/login', 'POST', { username: 'Mia Muster', password: PW })).status, 200);
  });

  await t.test('Registrieren mit Code: Konto und Beitritt zusammen oder gar nicht', async () => {
    const { id, code } = await invite({ maxUses: 1 });
    const count = () => accounts.prepare('SELECT COUNT(*) FROM accounts').pluck().get();
    const before = count();
    assert.equal((await newAccount('mia2', 'mia muster', code)).res.status, 409, 'Name im Team vergeben');
    assert.equal(count(), before);
    assert.equal(used(id), 0);
    const { b, res } = await newAccount('ben', 'Ben', code);
    assert.equal(res.body.status, 'joined');
    assert.equal((await b('/public/check')).status, 200);
    assert.equal((await newAccount('carl', 'Carl', code)).res.status, 410, 'aufgebraucht');
    assert.equal(count(), before as number + 1);
  });

  await t.test('widerrufene, abgelaufene und erfundene Codes gelten nicht', async () => {
    const { b } = await newAccount('dora');
    const revoked = await invite();
    await chef(`/auth/invite/${revoked.id}`, 'DELETE');
    const expired = await invite();
    team.prepare("UPDATE invites SET expires_at = '2020-01-01T00:00:00Z' WHERE id = ?").run(expired.id);
    for (const [code, status] of [[revoked.code, 404], [expired.code, 410], ['GIBTSNICHT', 404]] as const) {
      assert.equal((await b(`/public/join/${code}`)).status, status);
      assert.equal((await b('/public/join', 'POST', { code })).status, status);
    }
  });

  await t.test('mit Bestätigung: warten, ablehnen, erneut fragen, bestätigen', async () => {
    const { id, code } = await invite({ needsApproval: true });
    const { b, res } = await newAccount('emil', 'Emil', code);
    assert.equal(res.body.status, 'pending');
    assert.equal((await b('/auth/check')).body.account.joinRequest, 'pending');
    assert.equal((await b('/public/join', 'POST', { code })).status, 409, 'wartet schon');
    assert.equal(used(id), 1);
    assert.equal((await b('/public/members')).status, 401);
    const open = async () => (await chef('/admin/join-requests')).body as { id: number; name: string }[];
    const [first] = await open();
    assert.equal(first.name, 'Emil');
    assert.equal((await chef(`/admin/join-requests/${first.id}/reject`, 'POST')).status, 200);
    assert.equal((await b('/auth/check')).body.account.joinRequest, 'rejected');
    assert.equal((await chef(`/admin/join-requests/${first.id}/approve`, 'POST')).status, 404);
    assert.equal((await b('/public/join', 'POST', { code })).body.status, 'pending');
    const [second] = await open();
    const mia = browser();
    await mia('/auth/login', 'POST', { username: 'mia', password: PW });
    assert.equal((await mia(`/admin/join-requests/${second.id}/approve`, 'POST')).status, 403);
    assert.equal((await chef(`/admin/join-requests/${second.id}/approve`, 'POST')).status, 200);
    assert.equal((await b('/auth/check')).body.user.role, 'member');
    assert.deepEqual(await open(), []);
  });

  await t.test('vom Trainer angelegtes Profil: verbinden nur nach Bestätigung', async () => {
    const { body: profile } = await chef('/admin/persons', 'POST', { name: 'Finn Fischer', notes: 'Torwart' });
    const { code } = await invite();
    const { b, res } = await newAccount('finn', 'finn fischer', code);
    assert.equal(res.body.status, 'pending');
    const [request] = (await chef('/admin/join-requests')).body;
    assert.equal(request.personId, profile.id);
    const before = personCount();
    assert.equal((await chef(`/admin/join-requests/${request.id}/approve`, 'POST')).status, 200);
    assert.equal(personCount(), before);
    assert.equal((await b('/auth/check')).body.user.person_id, profile.id);
    assert.equal(team.prepare('SELECT username FROM persons WHERE id = ?').pluck().get(profile.id), 'finn');
  });

  await t.test('fremde Konten nehmen dem Team keine Namen weg', async () => {
    await newAccount('gustav');
    assert.equal((await chef('/admin/persons', 'POST', { name: 'Gustav' })).status, 200);
    assert.equal((await chef('/admin/admins', 'POST', { username: 'gustav', password: PW })).status, 409);
  });

  await t.test('Konto ohne Team löschen', async () => {
    const { b } = await newAccount('hanna');
    assert.equal((await b('/auth/account', 'DELETE', { password: PW, confirm: 'ja' })).status, 400);
    assert.equal((await b('/auth/account', 'DELETE', { password: 'falsch', confirm: 'LÖSCHEN' })).status, 401);
    assert.equal((await b('/auth/account', 'DELETE', { password: PW, confirm: 'LÖSCHEN' })).status, 200);
    assert.equal((await b('/auth/check')).status, 401);
    assert.equal((await browser()('/auth/login', 'POST', { username: 'hanna', password: PW })).status, 401);
  });
});
