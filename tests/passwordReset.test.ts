import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Import the real router only after moving to an isolated database directory.
// src/db/index.ts resolves data/data.db from process.cwd() at import time.
test('password reset API (isolated SQLite and HTTP server)', async (t) => {
  const previousCwd = process.cwd();
  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-password-reset-'));
  process.chdir(isolatedDir);
  process.env.ADMIN_PASSWORD = 'TemporaryFixturePassword1!';
  process.env.JWT_SECRET = 'isolated-test-session-secret-not-for-production';
  const { getTeamDb } = await import('../src/db/index.ts');
  const { DEFAULT_TEAM_ID, teamContext } = await import('../src/db/teams.ts');
  const db = getTeamDb(DEFAULT_TEAM_ID);
  const { passwordResetRouter } = await import('../src/api/routes/passwordReset.ts');
  const { default: express } = await import('express');
  const { default: cookieParser } = await import('cookie-parser');
  const { csrfProtection } = await import('../src/api/csrf.ts');
  const app = express();
  app.use(teamContext);
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', csrfProtection());
  app.use('/api/password-reset', passwordResetRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server unavailable');
  const base = `http://127.0.0.1:${address.port}`;
  t.after(() => {
    server.close();
    db.close();
    process.chdir(previousCwd);
    fs.rmSync(isolatedDir, { recursive: true, force: true });
  });
  async function post(route: string, body: unknown, headers: Record<string, string> = {}) {
    const bootstrap = await fetch(`${base}/api/password-reset/requests`);
    const cookie = bootstrap.headers.get('set-cookie')?.split(';')[0] || '';
    const csrf = cookie.split('=')[1] || '';
    const res = await fetch(`${base}/api${route}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf, ...headers },
      body: JSON.stringify(body),
    });
    const responseText = await res.text();
    return { status: res.status, body: JSON.parse(responseText.startsWith('{') ? responseText : JSON.stringify({ htmlError: responseText.slice(0, 500) })) as any };
  }
  const { default: jwt } = await import('jsonwebtoken');
  const adminRow = db.prepare('SELECT id, username FROM admin_users LIMIT 1').get() as { id: number; username: string };
  const adminBearer = `Bearer ${jwt.sign(adminRow, process.env.JWT_SECRET!)}`;
  async function get(route: string, auth?: string) {
    const res = await fetch(`${base}/api${route}`, { headers: auth ? { Authorization: auth } : {} });
    const responseText = await res.text();
    return { status: res.status, body: responseText.startsWith('{') ? JSON.parse(responseText) as any : { htmlError: responseText.slice(0, 100) } };
  }
  await t.test('request sends admin notification only for a real password account, without disclosing identity', async () => {
    db.prepare('INSERT INTO persons (name, username, password_hash) VALUES (?, ?, ?)').run('Fixture', 'reset-member', 'fixture-hash');
    const real = await post('/password-reset/request', { mode: 'member', username: 'reset-member' });
    const unknown = await post('/password-reset/request', { mode: 'member', username: 'nonexistent-fixture' });
    assert.deepEqual(real, unknown);
    assert.equal(real.status, 200);
    const notifications = db.prepare("SELECT title, message, link FROM notifications WHERE link = '/password-reset-requests'").all() as any[];
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].link, '/password-reset-requests');
    assert.doesNotMatch(JSON.stringify(notifications), /fixture-hash|code_hash/i);
  });
  let memberCode = '';
  await t.test('only full admins can view or approve requests; approval returns a one-time code', async () => {
    const unauth = await get('/password-reset/requests');
    assert.equal(unauth.status, 401);
    const memberRow = db.prepare('SELECT id FROM persons WHERE username = ?').get('reset-member') as { id: number };
    const memberToken = jwt.sign({ id: memberRow.id, name: 'Fixture', type: 'person' }, process.env.JWT_SECRET!);
    assert.equal((await get('/password-reset/requests', `Bearer ${memberToken}`)).status, 403);
    const list = await get('/password-reset/requests', adminBearer);
    assert.equal(list.status, 200);
    const pending = list.body.requests.find((row: any) => row.mode === 'member' && row.username === 'reset-member');
    assert.equal(pending.status, 'pending');
    const forbidden = await post(`/password-reset/requests/${pending.id}/approve`, {}, { Authorization: `Bearer ${memberToken}` });
    assert.equal(forbidden.status, 403);
    const approved = await post(`/password-reset/requests/${pending.id}/approve`, {}, { Authorization: adminBearer });
    assert.equal(approved.status, 200);
    assert.match(approved.body.code, /^[A-Za-z0-9_-]{32,}$/);
    memberCode = approved.body.code;
    const row = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(pending.id) as any;
    assert.equal(row.status, 'approved');
    assert.notEqual(row.code_hash, approved.body.code);
    assert.ok(Date.parse(row.expires_at) > Date.now());
    assert.ok(Date.parse(row.expires_at) < Date.now() + 20 * 60_000);
    assert.equal((await post(`/password-reset/requests/${pending.id}/approve`, {}, { Authorization: adminBearer })).status, 409);
    assert.doesNotMatch(JSON.stringify(await get('/password-reset/requests', adminBearer)), new RegExp(approved.body.code));
  });
  await t.test('completion is account-isolated, strong-password-only, transactional and one-use', async () => {
    db.prepare('INSERT INTO admin_users (username, password_hash) VALUES (?, ?)').run('reset-member', 'admin-original-hash');
    const request = await post('/password-reset/request', { mode: 'admin', username: 'reset-member' });
    assert.equal(request.status, 200);
    const adminRequest = (db.prepare("SELECT id FROM password_reset_requests WHERE mode = 'admin' AND username = ? AND status = 'pending'").get('reset-member') as any).id;
    const approvedAdmin = await post(`/password-reset/requests/${adminRequest}/approve`, {}, { Authorization: adminBearer });
    assert.equal(approvedAdmin.status, 200);
    const member = (db.prepare('SELECT * FROM persons WHERE username = ?').get('reset-member') as any);
    const originalHash = member.password_hash;
    db.prepare('UPDATE persons SET failed_login_attempts = 5, locked_until = ? WHERE id = ?').run('2099-01-01T00:00:00.000Z', member.id);
    const payload = { mode: 'member', username: 'reset-member', code: memberCode, newPassword: 'SecureReplacement1!' };
    assert.equal((await post('/password-reset/complete', { ...payload, mode: 'admin' })).status, 401);
    assert.equal((await post('/password-reset/complete', { ...payload, newPassword: 'weak' })).status, 400);
    assert.equal((await post('/password-reset/complete', payload)).status, 200);
    const changed = db.prepare('SELECT password_hash, failed_login_attempts, locked_until FROM persons WHERE id = ?').get(member.id) as any;
    assert.notEqual(changed.password_hash, originalHash);
    const { default: bcrypt } = await import('../src/api/bcryptCompat.ts');
    assert.ok(await bcrypt.compare(payload.newPassword, changed.password_hash));
    assert.equal(changed.failed_login_attempts, 0);
    assert.equal(changed.locked_until, null);
    assert.equal((await post('/password-reset/complete', payload)).status, 401);
    assert.equal((db.prepare('SELECT password_hash FROM admin_users WHERE username = ?').get('reset-member') as any).password_hash, 'admin-original-hash');
    assert.equal((await post('/password-reset/complete', { ...payload, mode: 'admin', code: approvedAdmin.body.code, newPassword: 'AdminReplacement1!' })).status, 200);
    assert.ok((db.prepare('SELECT password_hash FROM admin_users WHERE username = ?').get('reset-member') as any).password_hash !== 'admin-original-hash');
  });
  await t.test('reject, re-request and expired codes never change a password', async () => {
    db.prepare('INSERT INTO persons (name, username, password_hash) VALUES (?, ?, ?)').run('Other Fixture', 'other-member', 'other-original');
    const identity = { mode: 'member', username: 'other-member' };
    await post('/password-reset/request', identity);
    const first = (db.prepare("SELECT id FROM password_reset_requests WHERE username = 'other-member' ORDER BY id DESC LIMIT 1").get() as any).id;
    assert.equal((await post(`/password-reset/requests/${first}/reject`, {}, { Authorization: adminBearer })).status, 200);
    assert.equal((await post(`/password-reset/requests/${first}/approve`, {}, { Authorization: adminBearer })).status, 409);
    await post('/password-reset/request', identity);
    const second = (db.prepare("SELECT id FROM password_reset_requests WHERE username = 'other-member' ORDER BY id DESC LIMIT 1").get() as any).id;
    const approved = await post(`/password-reset/requests/${second}/approve`, {}, { Authorization: adminBearer });
    assert.equal(approved.status, 200);
    await post('/password-reset/request', identity);
    assert.equal((db.prepare('SELECT status, code_hash FROM password_reset_requests WHERE id = ?').get(second) as any).status, 'superseded');
    assert.equal((await post('/password-reset/complete', { ...identity, code: approved.body.code, newPassword: 'SecureReplacement1!' })).status, 401);
    const third = (db.prepare("SELECT id FROM password_reset_requests WHERE username = 'other-member' ORDER BY id DESC LIMIT 1").get() as any).id;
    const thirdApproval = await post(`/password-reset/requests/${third}/approve`, {}, { Authorization: adminBearer });
    db.prepare('UPDATE password_reset_requests SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', third);
    assert.equal((await post('/password-reset/complete', { ...identity, code: thirdApproval.body.code, newPassword: 'SecureReplacement1!' })).status, 401);
    assert.equal((db.prepare('SELECT status, code_hash FROM password_reset_requests WHERE id = ?').get(third) as any).code_hash, null);
    assert.equal((db.prepare("SELECT password_hash FROM persons WHERE username = 'other-member'").get() as any).password_hash, 'other-original');
  });
  await t.test('CSRF/origin checks and per-name request limit hold for public routes', async () => {
    const noCsrf = await fetch(`${base}/api/password-reset/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'member', username: 'reset-member' }) });
    assert.equal(noCsrf.status, 403);
    assert.equal((await post('/password-reset/request', { mode: 'member', username: 'reset-member' }, { Origin: 'https://evil.example' })).status, 403);
    for (let n = 0; n < 4; n++) await post('/password-reset/request', { mode: 'member', username: 'limit-test-name' });
    assert.equal((await post("/password-reset/request", { mode: "member", username: "LIMIT-TEST-NAME" })).status, 429);
  });
  await t.test('five incorrect codes revoke approval; deleted and passwordless members do not notify admins', async () => {
    db.prepare('INSERT INTO persons (name, username, password_hash) VALUES (?, ?, ?)').run('Attempts', 'attempt-member', 'original');
    const identity = { mode: 'member', username: 'attempt-member' };
    await post('/password-reset/request', identity);
    const id = (db.prepare("SELECT id FROM password_reset_requests WHERE username = 'attempt-member' ORDER BY id DESC LIMIT 1").get() as any).id;
    const approved = await post(`/password-reset/requests/${id}/approve`, {}, { Authorization: adminBearer });
    assert.equal(approved.status, 200);
    for (let n = 0; n < 5; n++) {
      assert.equal((await post('/password-reset/complete', { ...identity, code: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', newPassword: 'SecureReplacement1!' })).status, 401);
    }
    assert.equal((db.prepare('SELECT status, code_hash, attempts FROM password_reset_requests WHERE id = ?').get(id) as any).attempts, 5);
    const failedAudit = db.prepare("SELECT details FROM audit_log WHERE action = 'PASSWORD_RESET_CODE_FAILED' AND user_id = ?").all((db.prepare("SELECT id FROM persons WHERE username = 'attempt-member'").get() as any).id) as { details: string }[];
    assert.equal(failedAudit.length, 5);
    assert.doesNotMatch(JSON.stringify(failedAudit), /AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/);
    assert.equal((db.prepare('SELECT status, code_hash FROM password_reset_requests WHERE id = ?').get(id) as any).code_hash, null);
    assert.equal((await post('/password-reset/complete', { ...identity, code: approved.body.code, newPassword: 'SecureReplacement1!' })).status, 401);
    db.prepare('INSERT INTO persons (name, username, password_hash, deleted_at) VALUES (?, ?, ?, ?)').run('Deleted', 'deleted-member', 'original', nowIso());
    db.prepare('INSERT INTO persons (name, username) VALUES (?, ?)').run('Passwordless', 'passwordless-member');
    const before = (db.prepare("SELECT COUNT(*) AS n FROM password_reset_requests").get() as any).n;
    const unknown = await post('/password-reset/request', { mode: 'member', username: 'unknown-identity' });
    assert.deepEqual(await post('/password-reset/request', { mode: 'member', username: 'deleted-member' }), unknown);
    assert.deepEqual(await post('/password-reset/request', { mode: 'member', username: 'passwordless-member' }), unknown);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM password_reset_requests").get() as any).n, before);
  });
});
function nowIso() { return new Date().toISOString(); }
