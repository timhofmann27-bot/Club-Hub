import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PW = { admin: 'AdminPasswort-1', member: 'MitgliedPasswort-1', next: 'NeuesPasswort-1' };

test('Gemeinsame Konten', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-accounts-'));
  process.chdir(dir);
  Object.assign(process.env, {
    ADMIN_USERNAME: 'chef', ADMIN_PASSWORD: PW.admin, JWT_SECRET: 'isolated-test-session-secret-not-for-production',
  });
  const { getTeamDb } = await import('../src/db/index.ts');
  const { runInTeam } = await import('../src/db/teams.ts');
  const { teamContext } = await import('../src/api/session.ts');
  const { getAccountsDb, importTeamAccounts } = await import('../src/db/accounts.ts');
  const service = await import('../src/services/accountService.ts');
  const { default: bcrypt } = await import('../src/api/bcryptCompat.ts');
  const { default: jwt } = await import('jsonwebtoken');
  const { generateHOTP, decodeBase32 } = await import('../src/api/helpers.ts');

  // Stand der alten Version: Konten wieder weg, Daten wie vor dem Umstieg.
  const team = getTeamDb('1');
  const accounts = getAccountsDb();
  accounts.exec('DELETE FROM accounts');
  const hash = (pw: string) => bcrypt.hashSync(pw, 4);
  const person = (name: string, username: string | null, extra: Record<string, unknown> = {}) => {
    const row = { name, username, ...extra };
    const keys = Object.keys(row);
    return Number(team.prepare(`INSERT INTO persons (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(row)).lastInsertRowid);
  };
  const adminId = (team.prepare('SELECT id FROM admin_users').get() as any).id as number;
  const tim = person('Tim Muster', 'tim', { password_hash: hash(PW.member), google_id: 'google-tim' });
  team.prepare('UPDATE admin_users SET person_id = ? WHERE id = ?').run(tim, adminId);
  const erika = person('Erika', 'erika', { password_hash: hash(PW.member) });
  // Heißt so, wie sich jemand anderes anmeldet, und steht vor ihr in der Liste.
  const namesake = person('anna', 'anna.b', { password_hash: hash(PW.member) });
  const anna = person('Anna Vogel', 'anna', { password_hash: hash(PW.member) });
  const twins = [person('Müller', 'mueller1', { password_hash: hash(PW.member) }), person('MÜLLER', 'mueller2', { password_hash: hash(PW.member) })];
  const clash = person('Christa', 'CHEF', { password_hash: hash(PW.member) });
  const guest = person('Nur Gast', null);
  const gone = person('Ehemaliges Mitglied', null, { deleted_at: '2026-01-01' });
  const passkey = team.prepare("INSERT INTO webauthn_credentials (id, user_type, user_id, public_key, counter, transports) VALUES (?, ?, ?, 'pk', 3, '[]')");
  passkey.run('key-admin', 'admin', adminId);
  passkey.run('key-member', 'person', tim);
  const accountOf = (id: number) => service.accountOfPerson(id, '1');

  const { authRouter } = await import('../src/api/routes/auth.ts');
  const { publicRouter } = await import('../src/api/routes/member.ts');
  const { adminRouter } = await import('../src/api/routes/admin.ts');
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');
  const app = express();
  app.use(express.json(), cookieParser(), teamContext);
  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/admin', adminRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  t.after(() => {
    server.close();
    team.close();
    accounts.close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function browser(start: Record<string, string> = {}) {
    const jar = new Map(Object.entries(start));
    const call = async (route: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
      const res = await fetch(`${base}/api${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', Origin: base, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const c of res.headers.getSetCookie()) {
        const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!;
        if (v) jar.set(k, v); else jar.delete(k);
      }
      const text = await res.text();
      return { status: res.status, headers: res.headers, body: /^[{[]/.test(text) ? JSON.parse(text) : text };
    };
    return Object.assign(call, { jar });
  }
  const login = async (username: string, password: string, route = '/auth/login') => {
    const b = browser();
    return { b, res: await b(route, 'POST', { username, password }) };
  };
  const oldToken = (payload: object) => jwt.sign(payload, process.env.JWT_SECRET!, { expiresIn: '7d' });

  await t.test('Übernahme: ein Konto pro Mensch, mehrfaches Ausführen ändert nichts', () => {
    assert.equal(importTeamAccounts(team, '1'), 7);
    assert.equal(importTeamAccounts(team, '1'), 0);
    const account = accountOf(tim)!;
    assert.equal(account.username, 'chef');
    assert.equal(account.google_id, 'google-tim');
    assert.deepEqual(accounts.prepare('SELECT id FROM passkeys WHERE account_id = ? ORDER BY id').pluck().all(account.id), ['key-admin', 'key-member']);
    assert.equal(accountOf(guest), undefined);
    assert.equal(accountOf(gone), undefined);
  });

  await t.test('Anmeldenamen: Benutzername vor Anzeigename, Mehrdeutiges bleibt gesperrt', () => {
    const who = (name: string) => service.findAccountForLogin(name)?.id;
    assert.equal(who('anna'), accountOf(anna)!.id);
    assert.equal(who(' ANNA.B '), accountOf(namesake)!.id);
    assert.equal(who('erika'), accountOf(erika)!.id);
    assert.equal(who('tim'), accountOf(tim)!.id);
    assert.equal(who('Tim Muster'), accountOf(tim)!.id);
    assert.equal(who('müller'), undefined);
    assert.ok(twins.every((id) => accountOf(id)));
    // „CHEF“ gehört schon dem Admin: anderer Name plus Hinweis an die Verwaltung.
    assert.equal(accountOf(clash)!.username, 'Christa');
    assert.match(String(team.prepare("SELECT message FROM notifications WHERE title = 'Anmeldename geändert'").pluck().get()), /Christa/);
  });

  await t.test('eine Anmeldung für beide Passwörter und beide Wege', async () => {
    for (const [name, pw, route] of [['chef', PW.admin, '/auth/login'], ['tim', PW.member, '/auth/login'], ['tim', PW.admin, '/public/login']]) {
      const { b, res } = await login(name, pw, route);
      assert.equal(res.status, 200, `${name} ${route}`);
      assert.equal(res.body.role, 'admin');
      assert.equal((await b('/admin/settings')).status, 200);
      assert.equal((await b('/public/check')).body.isAdmin, true);
    }
    const { b, res } = await login('erika', PW.member);
    assert.equal(res.body.role, 'member');
    assert.equal((await b('/auth/check')).body.user.role, 'member');
    assert.equal((await b('/admin/admins')).status, 403);
    assert.equal((await login('erika', PW.admin)).res.status, 401);
    assert.equal((await login('gibtsnicht', PW.member)).res.status, 401);
  });

  await t.test('alte Sitzungen gelten weiter und werden umgetauscht', async () => {
    for (const [cookie, payload, role] of [
      ['vereinsrunde_admin_token', { id: adminId, username: 'chef', v: 1 }, 'admin'],
      ['vereinsrunde_person_token', { id: erika, name: 'Erika', type: 'person' }, 'member'],
    ] as const) {
      const b = browser({ [cookie]: oldToken(payload) });
      const first = await b('/auth/check');
      assert.equal(first.body.user.role, role);
      assert.ok(first.headers.get('x-session-token'));
      assert.deepEqual([...b.jar.keys()], ['club_hub_session']);
      const second = await b('/auth/check');
      assert.equal(second.status, 200);
      assert.equal(second.headers.get('x-session-token'), null, 'frische Sitzung wird nicht erneuert');
    }
    const bearer = await browser()('/auth/check', 'GET', undefined, { Authorization: `Bearer ${oldToken({ id: erika, type: 'person' })}` });
    assert.equal(bearer.status, 200);
  });

  await t.test('erfundene Cookies geben weder Zugang noch Admin-Rechte', async () => {
    assert.equal((await browser({ vereinsrunde_admin_token: 'x', club_hub_session: 'y' })('/auth/check')).status, 401);
    const { b } = await login('erika', PW.member);
    b.jar.set('vereinsrunde_admin_token', 'irgendwas');
    assert.equal((await b('/public/check')).body.isAdmin, false);
    const forged = jwt.sign({ type: 'account', aid: accountOf(tim)!.id }, 'falsch');
    assert.equal((await browser({ club_hub_session: forged })('/auth/check')).status, 401);
    const halfway = oldToken({ aid: accountOf(tim)!.id, temp: true });
    assert.equal((await browser({ club_hub_session: halfway })('/auth/check')).status, 401);
  });

  await t.test('Aktionsfotos nur für Angemeldete', async () => {
    fs.mkdirSync(path.join(dir, 'data', 'photos'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'data', 'photos', 'bild.jpg'), 'x');
    assert.equal((await browser()('/public/photos/bild.jpg')).status, 401);
    assert.equal((await (await login('erika', PW.member)).b('/public/photos/bild.jpg')).status, 200);
  });

  await t.test('Passwortwechsel meldet andere Geräte ab, dieses nicht', async () => {
    const other = (await login('erika', PW.member)).b;
    const legacy = browser({ vereinsrunde_person_token: jwt.sign({ id: erika, type: 'person', iat: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET!, { expiresIn: '7d' }) });
    await new Promise((r) => setTimeout(r, 1100)); // Token-Zeitstempel sind sekundengenau
    const { b } = await login('erika', PW.member);
    assert.equal((await b('/auth/account', 'PUT', { newPassword: PW.next })).status, 400);
    assert.equal((await b('/auth/account', 'PUT', { currentPassword: 'falsch', newPassword: PW.next })).status, 401);
    assert.equal((await b('/auth/account', 'PUT', { currentPassword: PW.member, newPassword: PW.next })).status, 200);
    assert.equal((await b('/auth/check')).status, 200);
    assert.equal((await other('/auth/check')).status, 401);
    assert.equal((await legacy('/auth/check')).status, 401);
    assert.equal((await login('erika', PW.member)).res.status, 401);
    // Kopie beim Team: Damit läuft im Notfall auch die vorige Version weiter.
    const copy = team.prepare('SELECT password_hash FROM persons WHERE id = ?').pluck().get(erika) as string;
    assert.ok(await bcrypt.compare(PW.next, copy));
  });

  await t.test('Anmeldename ändern: neuer gilt, vergebene werden abgelehnt', async () => {
    const { b } = await login('erika', PW.next);
    assert.equal((await b('/auth/account', 'PUT', { username: 'Chef' })).status, 409);
    assert.equal((await b('/auth/account', 'PUT', { username: 'erika.neu' })).status, 200);
    assert.equal((await login('erika.neu', PW.next)).res.status, 200);
    assert.equal(team.prepare('SELECT username FROM persons WHERE id = ?').pluck().get(erika), 'erika.neu');
    // Im Profil umbenannt: Anmelden geht mit dem neuen Anzeigenamen.
    assert.equal((await b('/public/profile', 'PUT', { name: 'Erika Neu' })).status, 200);
    assert.equal((await login('Erika Neu', PW.next)).res.status, 200);
  });

  await t.test('Admin-Rolle geben und nehmen, Anmeldung bleibt', async () => {
    const { b: chef } = await login('chef', PW.admin);
    const { b: member } = await login('erika.neu', PW.next);
    assert.equal((await member('/admin/admins/promote', 'POST', { personId: erika })).status, 403);
    assert.equal((await chef('/admin/admins/promote', 'POST', { personId: guest })).status, 400);
    const { body } = await chef('/admin/admins/promote', 'POST', { personId: erika });
    assert.equal((await chef('/admin/admins/promote', 'POST', { personId: erika })).status, 409);
    assert.equal((await member('/auth/check')).body.user.role, 'admin', 'gilt ohne neue Anmeldung');
    assert.equal((await chef(`/admin/admins/${body.id}`, 'DELETE')).status, 200);
    assert.equal((await member('/admin/admins')).status, 403);
    assert.equal((await login('erika.neu', PW.next)).res.status, 200);
    assert.equal((await chef(`/admin/admins/${adminId}`, 'DELETE')).status, 400);
  });

  await t.test('neuer Admin bekommt ein Konto; gelöschte Mitglieder verlieren nur das Team', async () => {
    const { b: chef } = await login('chef', PW.admin);
    assert.equal((await chef('/admin/admins', 'POST', { username: 'anna', password: PW.next })).status, 409);
    assert.equal((await chef('/admin/admins', 'POST', { username: 'zweiter', password: PW.next })).status, 200);
    const { b: second } = await login('zweiter', PW.next);
    const id = (await second('/auth/check')).body.user.person_id;
    assert.equal((await second(`/admin/persons/${id}`, 'DELETE')).status, 400);
    assert.equal((await chef(`/admin/persons/${id}`, 'DELETE')).status, 200);
    assert.equal((await second('/auth/check')).body.user, null);
    assert.equal((await second('/public/members')).status, 401);
    const { res } = await login('zweiter', PW.next);
    assert.equal(res.status, 200);
    assert.equal(res.body.hasTeam, false);
    assert.equal(team.prepare("SELECT COUNT(*) FROM admin_users WHERE username = 'zweiter'").pluck().get(), 0);
  });

  await t.test('2FA gilt für jedes Konto und jeden Anmeldenamen', async () => {
    const { b } = await login('anna.b', PW.member);
    const { body: setup } = await b('/auth/2fa/setup');
    assert.match(setup.qrDataUrl, /^data:image\/png/);
    const code = () => generateHOTP(decodeBase32(setup.secret), Math.floor(Date.now() / 30_000));
    assert.equal((await b('/auth/2fa/enable', 'POST', { secret: setup.secret, code: code() })).status, 200);
    const next = browser();
    const { body } = await next('/public/login', 'POST', { username: 'anna.b', password: PW.member });
    assert.equal(body.twoFactorRequired, true);
    assert.equal((await next('/auth/check')).status, 401);
    assert.equal((await next('/auth/login/2fa', 'POST', { tempToken: body.tempToken, code: '000000' === code() ? '111111' : '000000' })).status, 401);
    assert.equal((await next('/auth/login/2fa', 'POST', { tempToken: body.tempToken, code: code() })).status, 200);
    assert.equal((await next('/auth/check')).status, 200);
  });

  await t.test('Zugangsanfragen sind abgeschafft', async () => {
    const res = await browser()('/public/registration-request', 'POST', { name: 'Neu Hier' });
    assert.equal(res.status, 410);
    assert.equal(team.prepare('SELECT COUNT(*) FROM registration_requests').pluck().get(), 0);
  });

  await t.test('Abmelden sperrt das Token', async () => {
    const { b } = await login('chef', PW.admin);
    const token = b.jar.get('club_hub_session')!;
    assert.equal((await b('/auth/logout', 'POST')).status, 200);
    assert.equal(b.jar.has('club_hub_session'), false);
    assert.equal((await browser({ club_hub_session: token })('/auth/check')).status, 401);
  });

  await t.test('fünf Fehlversuche sperren das Konto', async () => {
    const id = accountOf(anna)!.id;
    for (let n = 0; n < 5; n++) runInTeam('1', () => service.registerFailedLogin(service.getAccount(id)!));
    assert.equal((await login('anna', PW.member)).res.status, 401);
  });

  await t.test('Konto löschen entfernt auch die Anmeldung', async () => {
    const { b } = await login('mueller1', PW.member);
    assert.equal((await b('/public/profile', 'DELETE', { confirm: 'LÖSCHEN', password: 'falsch' })).status, 401);
    assert.equal((await b('/public/profile', 'DELETE', { confirm: 'LÖSCHEN', password: PW.member })).status, 200);
    assert.equal((await b('/auth/check')).status, 401);
    assert.equal(service.findAccountForLogin('mueller1'), undefined);
  });

  await t.test('Neustart legt keinen zweiten Admin an und lässt Namen stehen', async () => {
    const { b } = await login('chef', PW.admin);
    assert.equal((await b('/auth/account', 'PUT', { username: 'vorstand' })).status, 200);
    const drops = team.prepare('SELECT COUNT(*) FROM shop_drops').pluck().get();
    const { initSchema } = await import('../src/db/schema.ts');
    initSchema(team, { seedAdmin: true });
    assert.equal(importTeamAccounts(team, '1'), 0);
    assert.deepEqual(team.prepare('SELECT username FROM admin_users').pluck().all(), ['vorstand']);
    assert.equal(team.prepare('SELECT name FROM persons WHERE id = ?').pluck().get(tim), 'Tim Muster');
    assert.equal(team.prepare('SELECT COUNT(*) FROM shop_drops').pluck().get(), drops);
  });
});
