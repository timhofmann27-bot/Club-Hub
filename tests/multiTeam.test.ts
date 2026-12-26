import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PW = 'Sicher-Passwort-1';

/** Zwei Teams mit denselben Nummern: Nichts darf von einem ins andere rutschen. */
test('Mehrere Teams über HTTP', async (t) => {
  const previousCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'club-hub-multi-'));
  process.chdir(dir);
  Object.assign(process.env, { ADMIN_USERNAME: 'chef', ADMIN_PASSWORD: PW, JWT_SECRET: 'isolated-test-session-secret-not-for-production' });
  delete process.env.TEAM_CREATION;
  const { closeTeamDb, getTeamDb } = await import('../src/db/index.ts');
  const { getAccountsDb } = await import('../src/db/accounts.ts');
  const { runInTeam, teamDir } = await import('../src/db/teams.ts');
  const { apiRouter } = await import('../src/api/index.ts');
  const { sendNotificationToPerson } = await import('../src/api/routes/push.ts');
  const { purgeDeletedTeams } = await import('../src/services/teamService.ts');
  const { default: webpush } = await import('web-push');
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');
  const one = getTeamDb('1');
  const accounts = getAccountsDb();
  const app = express();
  app.use(express.json(), cookieParser());
  app.use('/api', apiRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const pushed: { endpoint: string; payload: any }[] = [];
  (webpush as any).sendNotification = async (sub: any, payload: string) => { pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) }); };
  t.after(() => {
    server.close();
    one.close();
    accounts.close();
    process.chdir(previousCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function browser() {
    const jar = new Map<string, string>();
    return async (route: string, method = 'GET', body?: unknown, team?: string) => {
      const res = await fetch(`${base}/api${route}`, {
        method,
        headers: {
          'Content-Type': 'application/json', Origin: base, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
          ...(team && { 'X-Team': team }),
        },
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
  type Browser = ReturnType<typeof browser>;
  const login = async (username: string) => {
    const b = browser();
    assert.equal((await b('/auth/login', 'POST', { username, password: PW })).status, 200, username);
    return b;
  };
  const register = async (username: string, code?: string) => {
    const b = browser();
    assert.ok((await b('/public/register', 'POST', { username, name: username, password: PW, code })).status < 300, username);
    return b;
  };
  const invite = async (b: Browser, team: string) => (await b('/auth/invite', 'POST', { maxUses: 9 }, team)).body.code as string;
  const personIn = async (b: Browser, team: string) => (await b('/auth/check', 'GET', undefined, team)).body.user?.person_id as number;

  const chef = await login('chef');
  const erika = await register('erika', await invite(chef, '1')); // nur Team 1
  let two = '';
  let tina: Browser; // nur Team 2

  await t.test('gründen darf nur der Betreiber', async () => {
    assert.equal((await erika('/auth/check')).body.mayCreateTeam, false);
    assert.equal((await erika('/public/teams', 'POST', { name: 'Meins' })).status, 403);
    assert.equal((await browser()('/public/teams', 'POST', { name: 'Meins' })).status, 401);
    assert.equal((await chef('/public/teams', 'POST', { name: ' ' })).status, 400);
    const res = await chef('/public/teams', 'POST', { name: 'Chor & Co', preset: 'musik' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    two = res.body.id;
    const check = (await chef('/auth/check', 'GET', undefined, two)).body;
    assert.deepEqual(check.team, { id: two, name: 'Chor & Co' });
    assert.deepEqual(check.teams.map((x: any) => [x.id, x.role]), [['1', 'admin'], [two, 'admin']]);
    assert.equal((await chef('/auth/check')).body.team.id, '1', 'ohne Angabe gilt das erste Team');
    assert.equal(getTeamDb(two).prepare('SELECT password_hash FROM admin_users').pluck().get(), '!', 'Zugangsdaten bleiben in accounts.db');
  });

  await t.test('gleiche Nummern, getrennte Daten', async () => {
    tina = await register('tina', await invite(chef, two));
    assert.equal((await tina('/auth/check')).body.team.id, two);
    for (const [team, word] of [['1', 'Eins'], [two, 'Zwei']]) {
      const event = await chef('/admin/events', 'POST', { title: `Termin ${word}`, date: '2099-01-01T18:00', location: 'Halle', type: 'event' }, team);
      assert.equal(event.status, 200, JSON.stringify(event.body));
      assert.equal(event.body.id, 1);
      assert.ok((await chef('/admin/penalty-catalog', 'POST', { title: `Regel ${word}`, amount_cents: 500 }, team)).body.id);
      assert.ok((await chef('/public/board', 'POST', { title: `Post ${word}`, content: `Post ${word}`, category: 'general' }, team)).status);
      assert.equal((await chef('/admin/persons', 'POST', { name: `Person ${word}` }, team)).status, 200);
      assert.equal((await chef('/admin/dues', 'POST', { title: `Beitrag ${word}`, amount_cents: 1000, person_ids: [await personIn(chef, team)] }, team)).status, 201);
    }
    const routes = [
      '/admin/events', '/admin/events/1', '/admin/persons', '/admin/penalty-catalog', '/admin/dues', '/admin/finance-people', '/admin/admins',
      '/public/members', '/public/penalty-catalog', '/public/my-dues', '/public/dashboard', '/public/board', '/calendar/events', '/admin/system-settings',
    ];
    let words = 0;
    for (const route of routes) {
      const [a, b] = await Promise.all([chef(route, 'GET', undefined, '1'), chef(route, 'GET', undefined, two)]);
      assert.equal(a.status, b.status, route);
      const [left, right] = [JSON.stringify(a.body), JSON.stringify(b.body)];
      assert.doesNotMatch(left, /Zwei|Chor & Co|tina/, `${route} in Team 1`);
      assert.doesNotMatch(right, /Eins|erika/, `${route} in Team 2`);
      words += Number(/Eins/.test(left) && /Zwei/.test(right));
    }
    assert.ok(words >= 7, `nur ${words} Bereiche geprüft`);
  });

  await t.test('fremdes Team: 404 überall, kein Zugriff über Kopf oder Adresse', async () => {
    for (const [b, foreign] of [[erika, two], [tina, '1']] as [Browser, string][]) {
      for (const route of ['/public/members', '/public/dashboard', '/admin/events', '/admin/dues', '/calendar/events', '/auth/account']) {
        assert.equal((await b(route, 'GET', undefined, foreign)).status, 404, route);
        assert.equal((await b(`${route}?team=${foreign}`)).status, 404, `${route}?team`);
      }
      assert.notEqual((await b('/auth/check', 'GET', undefined, foreign)).body.team.id, foreign);
    }
    for (const bad of ['../1', 'gibtsnicht', 'A']) assert.equal((await erika('/public/members', 'GET', undefined, bad)).status, 404, bad);
    assert.equal((await browser()('/public/members', 'GET', undefined, two)).status, 401);
    // Admin in Team 1 zu sein, hilft in Team 2 nur, wenn man dort auch Admin ist.
    assert.equal((await tina('/admin/persons', 'GET', undefined, two)).status, 403);
  });

  await t.test('Bilder nur für das eigene Team', async () => {
    const file = 'gleich.webp';
    for (const [team, text] of [['1', 'bild-eins'], [two, 'bild-zwei']]) {
      fs.mkdirSync(path.join(teamDir(team), 'photos'), { recursive: true });
      fs.writeFileSync(path.join(teamDir(team), 'photos', file), text);
    }
    assert.equal((await chef(`/public/photos/${file}?team=${two}`)).body, 'bild-zwei');
    assert.equal((await chef(`/public/photos/${file}`)).body, 'bild-eins');
    assert.equal((await erika(`/public/photos/${file}?team=${two}`)).status, 404);
  });

  await t.test('Kalender-Abo und Gast-Link finden ihr Team ohne Anmeldung', async () => {
    const guest = browser();
    for (const [team, mine, other] of [['1', 'Termin Eins', 'Termin Zwei'], [two, 'Termin Zwei', 'Termin Eins']]) {
      const { body } = await chef('/public/profile', 'GET', undefined, team);
      const feed = await guest(`/public/calendar/sync/${body.sync_token}.ics`);
      assert.equal(feed.status, 200);
      assert.doesNotMatch(feed.body, new RegExp(other));
      const link = await chef('/admin/events/1/guest-link', 'POST', {}, team);
      const token = link.body.token as string;
      assert.ok(token, JSON.stringify(link.body));
      const view = await guest(`/public/guest-link/${token}`);
      assert.match(JSON.stringify(view.body), new RegExp(mine));
    }
    assert.equal((await guest('/public/calendar/sync/falsch')).status, 404);
    assert.equal((await guest('/public/guest-link/falsch')).status, 404);
  });

  await t.test('QR-Check-in gilt nur im Team der Aktion', async () => {
    const qr = (await chef('/admin/events/1/checkin-qr', 'GET', undefined, two)).body;
    assert.equal(qr.team, two);
    const image = (team: string) => browser()(`/public/checkin-qr?eventId=1&token=${qr.token}&team=${team}&format=svg`);
    assert.equal((await image(two)).status, 200);
    assert.equal((await image('1')).status, 400);
    assert.equal((await chef('/public/events/1/checkin', 'POST', { token: qr.token }, '1')).status, 400);
    assert.equal((await erika('/public/events/1/checkin', 'POST', { token: qr.token }, two)).status, 404);
    assert.equal((await browser()('/public/events/1/checkin', 'POST', { token: qr.token }, two)).status, 401);
    assert.equal((await tina('/public/events/1/checkin', 'POST', { token: qr.token }, two)).status, 200);
    assert.equal(one.prepare('SELECT COUNT(*) FROM invitees WHERE checked_in = 1').pluck().get(), 0);
  });

  await t.test('weiterem Team beitreten; Push nennt das Team', async () => {
    const sub = { endpoint: 'https://push.example/geraet', keys: { p256dh: 'p', auth: 'a' } };
    assert.equal((await erika('/push/subscribe', 'POST', sub)).status, 201);
    await runInTeam('1', async () => sendNotificationToPerson(await personIn(erika, '1'), { title: 'Hallo', body: 'x', url: '/events/1' }));
    assert.deepEqual([pushed.at(-1)!.payload.title, pushed.at(-1)!.payload.url], ['Hallo', '/events/1'], 'ein Team: wie bisher');

    const joined = await erika('/public/join', 'POST', { code: await invite(chef, two) });
    assert.deepEqual(joined.body, { status: 'joined', team: two });
    assert.equal((await erika('/public/join', 'POST', { code: await invite(chef, two) })).status, 409);
    const id = await personIn(erika, two);
    await runInTeam(two, () => sendNotificationToPerson(id, { title: 'Hallo', body: 'x', url: '/events/1?a=1#b' }));
    assert.deepEqual(pushed.at(-1)!.payload, { title: 'Chor & Co: Hallo', body: 'x', url: `/events/1?a=1&team=${two}#b`, team: two });

    // Jemand anderes meldet sich auf demselben Gerät an.
    assert.equal((await tina('/push/subscribe', 'POST', sub)).status, 201);
    assert.equal(one.prepare('SELECT COUNT(*) FROM push_subscriptions').pluck().get(), 0);
    assert.equal(getTeamDb(two).prepare('SELECT person_id FROM push_subscriptions').pluck().get(), await personIn(tina, two));
  });

  await t.test('Admin eines Teams kommt nicht über Name oder Passwort an fremde Konten', async () => {
    const id = await personIn(erika, two);
    assert.equal((await chef(`/admin/persons/${id}`, 'PUT', { name: 'erika', username: 'uebernommen' }, two)).status, 409);
    // Erika ist in zwei Teams: Die Freigabe erteilt der Betreiber, nicht Team 2.
    assert.ok((await browser()('/password-reset/request', 'POST', { username: 'erika' })).status < 300);
    assert.ok((await browser()('/password-reset/request', 'POST', { username: 'tina' })).status < 300);
    const teams = accounts.prepare('SELECT a.username, r.team_id FROM password_reset_requests r JOIN accounts a ON a.id = r.account_id ORDER BY a.username').raw().all();
    assert.deepEqual(teams, [['erika', '1'], ['tina', two]]);
  });

  await t.test('Kassenrecht: Schatzmeister verwaltet Geld, sonst nichts', async () => {
    const id = await personIn(tina, two);
    assert.equal((await tina('/admin/dues')).status, 403);
    const role = (await chef('/admin/team-roles', 'POST', { name: 'Schatzmeister', can_finance: true }, two)).body.id;
    assert.equal((await chef('/admin/team-roles', 'POST', { name: 'schatzmeister', can_finance: true }, two)).status, 409);
    assert.equal((await chef(`/admin/team-roles/person/${id}`, 'PUT', { role_ids: [role] }, two)).status, 200);
    assert.equal((await tina('/auth/check')).body.user.can_finance, true);
    assert.equal((await tina('/admin/dues/1/persons/1', 'PATCH', { status: 'paid' })).status, 200);
    assert.equal((await tina('/admin/penalties', 'POST', { catalog_id: 1, person_ids: [id] })).status, 200);
    assert.equal((await tina('/admin/penalties')).body.length, 1);
    for (const route of ['/admin/persons', '/admin/team-roles', '/admin/penalty-catalog', '/admin/system-settings']) assert.equal((await tina(route)).status, 403, route);
    assert.equal((await tina(`/admin/team-roles/person/${id}`, 'PUT', { role_ids: [role] })).status, 403);
    assert.deepEqual((await tina('/public/members')).body.find((m: any) => m.id === id).roles, ['Schatzmeister']);
    assert.equal(one.prepare("SELECT status FROM due_payments").pluck().get(), 'open', 'Team 1 unberührt');
  });

  await t.test('verlassen: nur dieses Team, der letzte Admin nicht', async () => {
    const last = await chef('/public/teams/leave', 'POST', {}, two);
    assert.equal(last.status, 400);
    assert.match(last.body.error, /Chor & Co/);
    assert.equal((await erika('/public/teams/leave', 'POST', {}, two)).status, 200);
    assert.equal((await erika('/public/members', 'GET', undefined, two)).status, 404);
    const check = (await erika('/auth/check', 'GET', undefined, two)).body;
    assert.deepEqual([check.team.id, check.teams.length], ['1', 1]);
  });

  await t.test('Konto löschen prüft alle Teams, bevor etwas verschwindet', async () => {
    const id = await personIn(erika, '1');
    assert.equal((await chef('/admin/admins/promote', 'POST', { personId: id }, '1')).status, 200);
    const res = await chef('/public/profile', 'DELETE', { confirm: 'LÖSCHEN', password: PW }, '1');
    assert.equal(res.status, 400, 'letzter Admin im zweiten Team');
    assert.match(res.body.error, /Chor & Co/);
    assert.equal((await chef('/auth/check')).body.teams.length, 2);
    assert.equal((await tina('/public/profile', 'DELETE', { confirm: 'LÖSCHEN', password: 'falsch' })).status, 401);
    assert.equal((await tina('/public/profile', 'DELETE', { confirm: 'LÖSCHEN', password: PW })).status, 200);
    assert.equal((await tina('/auth/check')).status, 401);
  });

  await t.test('Team löschen: nur mit Namen, nie das erste, 30 Tage aufgehoben', async () => {
    assert.equal((await chef('/public/teams/current', 'DELETE', { name: 'Club-Hub' }, '1')).status, 400);
    assert.equal((await chef('/public/teams/current', 'DELETE', { name: 'Falsch' }, two)).status, 400);
    assert.equal((await chef('/public/teams/current', 'DELETE', { name: 'Chor & Co' }, two)).status, 200);
    assert.equal(fs.existsSync(teamDir(two)), false);
    assert.equal((await chef('/public/members', 'GET', undefined, two)).status, 404);
    assert.equal(fs.existsSync(teamDir(two)), false, 'späte Anfrage legt nichts neu an');
    assert.equal((await chef('/auth/check', 'GET', undefined, two)).body.teams.length, 1);
    const trash = path.join(dir, 'data', 'teams-deleted');
    assert.equal(fs.readdirSync(trash).length, 1);
    purgeDeletedTeams(Date.now() + 29 * 86_400_000);
    assert.equal(fs.readdirSync(trash).length, 1);
    purgeDeletedTeams(Date.now() + 31 * 86_400_000);
    assert.equal(fs.readdirSync(trash).length, 0);
    closeTeamDb(two);
  });

  await t.test('TEAM_CREATION=everyone öffnet das Gründen für alle Konten', async () => {
    process.env.TEAM_CREATION = 'everyone';
    const neu = await register('neu');
    const res = await neu('/public/teams', 'POST', { name: 'Eigenes' });
    assert.equal(res.status, 201);
    const check = (await neu('/auth/check')).body;
    assert.deepEqual([check.team.id, check.user.role], [res.body.id, 'admin']);
    delete process.env.TEAM_CREATION;
    closeTeamDb(res.body.id);
  });
});
