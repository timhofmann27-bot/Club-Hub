import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import bcrypt from '../bcryptCompat.ts';
import { db, teamName } from '../../db/index.ts';
import { contextTeamId, currentTeamId, outsideTeam, runInTeam } from '../../db/teams.ts';
import { getAccountsDb } from '../../db/accounts.ts';
import { getWebAuthnContext, getPlatformAuthenticatorSelection } from '../../lib/webauthnServer.ts';
import { JWT_SECRET, clearSessionCookies, generateSecretBase32, isSuspiciousIP, issueSession, logAudit, loginLimiter, requireAccount, requireAuth, resolveSession, revokeRequestTokens, verifyTOTP, webAuthnOptionsLimiter } from '../helpers.ts';
import { accountSettingsSchema, loginSchema } from '../schemas.ts';
import { buildLoginRateLimitKey, buildTwoFactorRateLimitKey, normalizeLoginIdentifier } from '../../lib/authIdentifiers.ts';
import {
  LoginNameTakenError, changeLoginName, deleteTeamlessAccount, findAccountForLogin, getAccount, isLocked, isMemberNameFree, isTeamAdmin, membershipsOf,
  passwordMatches, personOfAccount, registerFailedLogin, resetFailedLogins, setPassword, setTotpSecret, type Account,
} from '../../services/accountService.ts';

import { createInviteCode, joinRequestStatus } from '../../services/registrationService.ts';
import { mayCreateTeam } from '../../services/teamService.ts';

export const authRouter = Router();

const genericLoginError = 'Ungültige Anmeldedaten oder Account gesperrt.';

/**
 * Anmelden gehört zum Konto, nicht zum Team im alten Cookie: protokolliert wird
 * im ersten Team des Kontos, ohne Team beim Betreiber.
 */
function atHome<T>(account: Account | undefined, fn: () => T): T {
  const [home] = account ? membershipsOf(account.id) : [];
  return home ? runInTeam(home.teamId, fn) : outsideTeam(fn);
}

/** Wer das Konto im aktuellen Team ist – fürs Audit-Log (Admin-ID bzw. Personen-ID). */
function auditIdentity(account: Account | undefined): ['admin' | 'person', number | null] {
  const personId = account && contextTeamId() ? personOfAccount(account.id) : null;
  const admin = personId ? db.prepare('SELECT id FROM admin_users WHERE person_id = ?').get(personId) as { id: number } | undefined : undefined;
  return admin ? ['admin', admin.id] : ['person', personId];
}

const auditLogin = (account: Account | undefined, action: string, details: object, ip: string | undefined) =>
  atHome(account, () => logAudit(...auditIdentity(account), action, details, ip));

/** Admins über eine Anmeldung aus einem neuen Netz informieren. */
function warnAboutNewIp(adminId: number, username: string, ip: string | undefined): void {
  try {
    const past = (db.prepare("SELECT ip_address FROM audit_log WHERE user_type = 'admin' AND user_id = ? AND action = 'LOGIN_SUCCESS' ORDER BY timestamp DESC LIMIT 20")
      .all(adminId) as { ip_address: string | null }[]).map((l) => l.ip_address).filter((x): x is string => !!x);
    if (past.length === 0 || !isSuspiciousIP(ip || '', past)) return;
    logAudit('admin', adminId, 'SUSPICIOUS_LOGIN_IP', { currentIP: ip, pastIPs: past }, ip);
    db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) SELECT 'admin', id, 'Verdächtiger Login erkannt', ?, '/einstellungen' FROM admin_users")
      .run(`Ein Login auf dem Admin-Account von @${username} wurde von einer neuen IP-Adresse (${ip}) registriert.`);
  } catch (err) {
    console.error('Error in login IP alert check:', err);
  }
}

/** Anmeldung abschließen: Fehlversuche zurücksetzen, protokollieren, Sitzung ausstellen. */
export function completeLogin(req: any, res: any, account: Account, method: 'password' | 'webauthn' | 'google') {
  resetFailedLogins(account.id);
  atHome(account, () => {
    const [type, id] = auditIdentity(account);
    if (type === 'admin' && id) warnAboutNewIp(id, account.username, req.ip);
    logAudit(type, id, 'LOGIN_SUCCESS', { method }, req.ip);
  });
  return issueSession(res, account.id);
}

/** Eine Anmeldung für alle. `/api/public/login` zeigt aus alter Zeit auch hierher. */
export async function handleLogin(req: any, res: any) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten' });
  const { username, password } = parsed.data;
  try {
    const account = findAccountForLogin(username);
    const fail = (reason: string) => {
      auditLogin(account, 'LOGIN_FAILED', { reason, ...(account ? {} : { username }) }, req.ip);
      return res.status(401).json({ error: genericLoginError });
    };
    const matches = await passwordMatches(account, password);
    if (!account || !account.password_hash) return fail('user_not_found_or_no_password');
    if (isLocked(account)) return fail('account_locked');
    if (!matches) return fail(registerFailedLogin(account) ? 'account_locked_after_attempts' : 'invalid_password');

    if (account.totp_secret) {
      const tempToken = jwt.sign({ aid: account.id, temp: true }, JWT_SECRET, { expiresIn: '5m' });
      return res.json({ twoFactorRequired: true, tempToken });
    }
    const session = completeLogin(req, res, account, 'password');
    loginLimiter.resetKey(buildLoginRateLimitKey(req.ip, username));
    res.json({ success: true, ...session });
  } catch (e) {
    console.error('[Login]', e);
    res.status(500).json({ error: 'Anmeldung fehlgeschlagen. Bitte später erneut versuchen.' });
  }
}

authRouter.post('/login', loginLimiter, handleLogin);

authRouter.post('/login/2fa', loginLimiter, (req, res) => {
  const parsed = z.object({ code: z.string().length(6), tempToken: z.string().min(20).max(2048) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten' });
  const { code, tempToken } = parsed.data;
  let accountId: number;
  try {
    const decoded = jwt.verify(tempToken, JWT_SECRET) as any;
    if (!decoded.temp || !decoded.aid) throw new Error('Kein Zwischenschritt-Token');
    accountId = Number(decoded.aid);
  } catch {
    return res.status(401).json({ error: 'Die Anmeldung ist abgelaufen. Bitte noch einmal starten.' });
  }
  const account = getAccount(accountId);
  if (!account?.totp_secret) return res.status(401).json({ error: 'Ungültige Anmeldedaten.' });
  if (isLocked(account)) {
    auditLogin(account, 'LOGIN_FAILED', { reason: 'account_locked_2fa' }, req.ip);
    return res.status(429).json({ error: 'Account ist gesperrt.' });
  }
  if (!verifyTOTP(code, account.totp_secret)) {
    const locked = registerFailedLogin(account);
    auditLogin(account, 'LOGIN_FAILED', { reason: locked ? 'account_locked_after_2fa_attempts' : 'invalid_2fa_code' }, req.ip);
    return locked
      ? res.status(429).json({ error: 'Ungültiger Code. Account gesperrt.' })
      : res.status(401).json({ error: 'Ungültiger Authentifizierungscode.' });
  }
  const session = completeLogin(req, res, account, 'password');
  loginLimiter.resetKey(buildTwoFactorRateLimitKey(req.ip, tempToken));
  res.json({ success: true, ...session });
});

// --- PASSKEYS ---
const isoIn = (ms: number) => new Date(Date.now() + ms).toISOString();

function storeChallenge(accountId: number, challenge: string, purpose: 'registration' | 'authentication') {
  const accounts = getAccountsDb();
  accounts.prepare('DELETE FROM passkey_challenges WHERE expires_at < ?').run(isoIn(0));
  accounts.prepare('INSERT INTO passkey_challenges (challenge, account_id, purpose, expires_at) VALUES (?, ?, ?, ?)')
    .run(challenge, accountId, purpose, isoIn(5 * 60_000));
}

/** Jede Challenge gilt genau einmal. */
const consumeChallenge = (accountId: number, challenge: unknown, purpose: string): boolean =>
  typeof challenge === 'string' && getAccountsDb()
    .prepare('DELETE FROM passkey_challenges WHERE challenge = ? AND account_id = ? AND purpose = ? AND expires_at > ?')
    .run(challenge, accountId, purpose, isoIn(0)).changes === 1;

const passkeysOf = (accountId: number) =>
  (getAccountsDb().prepare('SELECT id, transports FROM passkeys WHERE account_id = ?').all(accountId) as { id: string; transports: string | null }[])
    .map((c) => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined }));

const passkeyLoginSchema = z.object({
  username: z.string().transform(normalizeLoginIdentifier).pipe(z.string().min(1).max(50)),
});

authRouter.post('/webauthn/register/options', requireAuth, async (req: any, res) => {
  try {
    const ctx = getWebAuthnContext(req);
    const options = await generateRegistrationOptions({
      rpName: ctx.rpName,
      rpID: ctx.rpID,
      userID: Buffer.from(`account:${req.account.id}`, 'utf8'),
      userName: req.account.username,
      userDisplayName: req.person.name,
      timeout: 60000,
      attestationType: 'none',
      excludeCredentials: passkeysOf(req.account.id),
      authenticatorSelection: getPlatformAuthenticatorSelection(),
    } as any);
    storeChallenge(req.account.id, options.challenge, 'registration');
    res.json(options);
  } catch (e: any) {
    console.error('[WebAuthn] registration options failed:', e);
    res.status(500).json({ error: 'Fingerabdruck-Registrierung konnte nicht vorbereitet werden.' });
  }
});

authRouter.post('/webauthn/register/verify', requireAuth, async (req: any, res) => {
  try {
    const challenge = req.body?.challenge || req.body?.expectedChallenge;
    if (!consumeChallenge(req.account.id, challenge, 'registration')) {
      return res.status(400).json({ error: 'Fingerabdruck-Sitzung abgelaufen. Bitte erneut versuchen.' });
    }
    const ctx = getWebAuthnContext(req);
    const verification = await verifyRegistrationResponse({
      response: req.body.response,
      expectedChallenge: challenge,
      expectedOrigin: ctx.origin,
      expectedRPID: ctx.rpID,
      requireUserVerification: true,
    } as any);
    if (!verification.verified || !verification.registrationInfo?.credential) {
      return res.status(400).json({ error: 'Fingerabdruck konnte nicht bestätigt werden.' });
    }
    const cred = verification.registrationInfo.credential;
    // Kein REPLACE: Ein fremder Passkey darf nie das Konto wechseln.
    getAccountsDb().prepare(`
      INSERT INTO passkeys (id, account_id, public_key, counter, transports, label, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      cred.id, req.account.id, Buffer.from(cred.publicKey).toString('base64url'), cred.counter || 0,
      JSON.stringify(cred.transports || []), String(req.body?.label || 'Fingerabdruck / Passkey').slice(0, 100),
    );
    res.json({ success: true });
  } catch (e: any) {
    console.error('[WebAuthn] registration verify failed:', e);
    res.status(400).json({ error: 'Fingerabdruck konnte nicht aktiviert werden.' });
  }
});

authRouter.get('/webauthn/credentials', requireAuth, (req: any, res) => {
  res.json({ credentials: getAccountsDb().prepare(
    'SELECT id, label, created_at, last_used_at FROM passkeys WHERE account_id = ? ORDER BY created_at DESC',
  ).all(req.account.id) });
});

authRouter.delete('/webauthn/credentials/:id', requireAuth, (req: any, res) => {
  const result = getAccountsDb().prepare('DELETE FROM passkeys WHERE id = ? AND account_id = ?').run(req.params.id, req.account.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Fingerabdruck nicht gefunden.' });
  logAudit(req.role === 'admin' ? 'admin' : 'person', req.admin.id, 'WEBAUTHN_CREDENTIAL_REMOVED', { credentialId: req.params.id }, req.ip);
  res.json({ success: true });
});

authRouter.post('/webauthn/login/options', webAuthnOptionsLimiter, async (req, res) => {
  try {
    const { username } = passkeyLoginSchema.parse(req.body);
    const account = findAccountForLogin(username);
    const allowCredentials = account ? passkeysOf(account.id) : [];
    if (!account || allowCredentials.length === 0) {
      return res.status(404).json({ error: 'Für diesen Benutzer ist noch kein Fingerabdruck eingerichtet.' });
    }
    const options = await generateAuthenticationOptions({
      rpID: getWebAuthnContext(req).rpID, timeout: 60000, userVerification: 'required', allowCredentials,
    } as any);
    storeChallenge(account.id, options.challenge, 'authentication');
    res.json(options);
  } catch (e: any) {
    console.error('[WebAuthn] login options failed:', e);
    res.status(400).json({ error: 'Fingerabdruck-Login konnte nicht vorbereitet werden.' });
  }
});

authRouter.post('/webauthn/login/verify', loginLimiter, async (req, res) => {
  try {
    const { username } = passkeyLoginSchema.parse(req.body);
    const challenge = req.body?.challenge || req.body?.expectedChallenge;
    const account = findAccountForLogin(username);
    const stored = getAccountsDb().prepare('SELECT * FROM passkeys WHERE id = ? AND account_id = ?')
      .get(String(req.body?.response?.id ?? ''), account?.id ?? 0) as { id: string; public_key: string; counter: number; transports: string | null } | undefined;
    if (!account || !stored) {
      return res.status(401).json({ error: 'Der Fingerabdruck passt nicht zu diesem Benutzer.' });
    }
    if (!consumeChallenge(account.id, challenge, 'authentication')) {
      return res.status(400).json({ error: 'Fingerabdruck-Sitzung abgelaufen. Bitte erneut versuchen.' });
    }
    const ctx = getWebAuthnContext(req);
    const verification = await verifyAuthenticationResponse({
      response: req.body.response,
      expectedChallenge: challenge,
      expectedOrigin: ctx.origin,
      expectedRPID: ctx.rpID,
      credential: {
        id: stored.id,
        publicKey: Buffer.from(stored.public_key, 'base64url'),
        counter: stored.counter || 0,
        transports: stored.transports ? JSON.parse(stored.transports) : undefined,
      },
      requireUserVerification: true,
    } as any);
    if (!verification.verified) return res.status(401).json({ error: 'Fingerabdruck-Login fehlgeschlagen.' });
    getAccountsDb().prepare('UPDATE passkeys SET counter = ?, last_used_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(verification.authenticationInfo?.newCounter || stored.counter || 0, stored.id);
    const session = completeLogin(req, res, account, 'webauthn');
    loginLimiter.resetKey(buildLoginRateLimitKey(req.ip, req.body?.username));
    res.json({ success: true, ...session });
  } catch (e: any) {
    console.error('[WebAuthn] login verify failed:', e);
    res.status(400).json({ error: 'Fingerabdruck-Login fehlgeschlagen.' });
  }
});

// --- SITZUNG & KONTO ---
export function handleLogout(req: any, res: any) {
  revokeRequestTokens(req);
  logAudit(null, null, 'LOGOUT', {}, req.ip);
  clearSessionCookies(res);
  res.json({ success: true });
}
authRouter.post('/logout', handleLogout);

const teamsOf = (accountId: number) => membershipsOf(accountId)
  .map((m) => ({ id: m.teamId, name: teamName(m.teamId), role: isTeamAdmin(m) ? 'admin' : 'member' }));

authRouter.get('/check', (req: any, res, next) => {
  if (resolveSession(req)) return next();
  // Angemeldet, aber in keinem Team: Die App zeigt „Team beitreten“.
  requireAccount(req, res, () => {
    const account = getAccount(req.account.id)!;
    res.json({
      user: null,
      account: {
        username: account.username,
        name: account.display_name || account.username,
        hasPassword: !!account.password_hash,
        joinRequest: joinRequestStatus(account.id),
        mayCreateTeam: mayCreateTeam(account.id),
      },
    });
  });
}, requireAuth, (req: any, res) => {
  const person = db.prepare('SELECT avatar_url, equipped_theme, sync_token FROM persons WHERE id = ?').get(req.person.id) as any;
  const admin = req.role === 'admin' ? db.prepare('SELECT avatar_url FROM admin_users WHERE id = ?').get(req.admin.id) as any : null;
  res.json({
    user: {
      id: req.admin.id,
      person_id: req.person.id,
      username: req.admin.username,
      role: req.role,
      avatar_url: admin?.avatar_url || person?.avatar_url || null,
      equipped_theme: person?.equipped_theme || null,
      sync_token: person?.sync_token || null,
      can_finance: req.canFinance,
    },
    team: { id: currentTeamId(), name: teamName(currentTeamId()) },
    teams: teamsOf(req.account.id),
    mayCreateTeam: mayCreateTeam(req.account.id),
  });
});

authRouter.get('/account', requireAuth, (req: any, res) => {
  const account = getAccount(req.account.id)!;
  res.setHeader('Cache-Control', 'no-store');
  res.json({ username: account.username, hasPassword: !!account.password_hash, twoFactorEnabled: !!account.totp_secret });
});

/** Konto ohne Team löschen. Mitglieder löschen es über ihr Profil (DELETE /api/public/profile). */
authRouter.delete('/account', requireAccount, async (req: any, res) => {
  const parsed = z.object({ password: z.string().max(200).optional(), confirm: z.string().max(20) }).safeParse(req.body);
  if (!parsed.success || parsed.data.confirm.trim().toUpperCase() !== 'LÖSCHEN') {
    return res.status(400).json({ error: 'Bitte zur Bestätigung LÖSCHEN eintippen.' });
  }
  const account = getAccount(req.account.id)!;
  if (account.password_hash && !(await passwordMatches(account, parsed.data.password ?? ''))) {
    return res.status(401).json({ error: 'Passwort ist falsch.' });
  }
  if (!deleteTeamlessAccount(account.id)) return res.status(409).json({ error: 'Du bist noch in einem Team. Lösche dein Konto in den Einstellungen.' });
  revokeRequestTokens(req);
  clearSessionCookies(res);
  res.json({ success: true });
});

interface AccountChange { username?: string; currentPassword?: string; newPassword?: string }

/**
 * Anmeldename und/oder Passwort ändern. Ein neues Passwort meldet alle anderen
 * Geräte ab; dieses bekommt eine neue Sitzung.
 */
export async function updateAccount(req: any, res: any, input: AccountChange): Promise<{ status: number; error?: string; token?: string }> {
  const account = getAccount(req.account.id)!;
  // Reine Google-Konten legen ihr erstes Passwort ohne Bestätigung fest.
  if (input.newPassword && account.password_hash) {
    if (!input.currentPassword) return { status: 400, error: 'Aktuelles Passwort wird benötigt' };
    if (!(await passwordMatches(account, input.currentPassword))) return { status: 401, error: 'Aktuelles Passwort ist falsch' };
  }
  const [type, id] = auditIdentity(account);
  if (input.username && input.username !== account.username) {
    if (!isMemberNameFree(input.username, req.person.id)) return { status: 409, error: 'Benutzername oder Anzeigename bereits vergeben' };
    try {
      changeLoginName(account.id, input.username);
    } catch (e) {
      if (e instanceof LoginNameTakenError) return { status: 409, error: e.message };
      throw e;
    }
    logAudit(type, id, 'USERNAME_CHANGED', { username: input.username }, req.ip);
  }
  if (!input.newPassword) return { status: 200 };
  setPassword(account.id, await bcrypt.hash(input.newPassword, 12));
  revokeRequestTokens(req);
  logAudit(type, id, 'PASSWORD_CHANGED', {}, req.ip);
  const { token } = issueSession(res, account.id);
  res.setHeader('X-Session-Token', token);
  return { status: 200, token };
}

authRouter.put('/account', requireAuth, async (req: any, res) => {
  const parsed = accountSettingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Ungültige Eingabedaten' });
  try {
    const result = await updateAccount(req, res, parsed.data);
    if (result.error) return res.status(result.status).json({ error: result.error });
    res.json({ success: true, token: result.token });
  } catch (e) {
    console.error('[Konto]', e);
    res.status(500).json({ error: 'Änderung konnte nicht gespeichert werden.' });
  }
});

// Zwei-Faktor-Schutz gehört zum Konto. Eingehängt auch unter /admin/2fa.
export const twoFactorRouter = Router();
twoFactorRouter.use(requireAuth);
twoFactorRouter.get('/setup', async (req: any, res, next) => {
  try {
    const secret = generateSecretBase32(20);
    const otpauthUrl = `otpauth://totp/Club-Hub:${encodeURIComponent(req.account.username)}?secret=${secret}&issuer=Club-Hub`;
    res.setHeader('Cache-Control', 'no-store');
    // QR-Code hier erzeugen: Der Schlüssel darf an keinen fremden Dienst gehen.
    res.json({ secret, otpauthUrl, qrDataUrl: await QRCode.toDataURL(otpauthUrl, { width: 384, margin: 1 }) });
  } catch (e) {
    next(e);
  }
});
twoFactorRouter.post('/enable', (req: any, res) => {
  const parsed = z.object({ code: z.string().length(6), secret: z.string().min(16).max(64) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten' });
  if (!verifyTOTP(parsed.data.code, parsed.data.secret)) return res.status(400).json({ error: 'Ungültiger Code. Bitte versuche es erneut.' });
  setTotpSecret(req.account.id, parsed.data.secret);
  logAudit(req.role === 'admin' ? 'admin' : 'person', req.admin.id, '2FA_ENABLED', {}, req.ip);
  res.json({ success: true });
});
twoFactorRouter.post('/disable', (req: any, res) => {
  setTotpSecret(req.account.id, null);
  logAudit(req.role === 'admin' ? 'admin' : 'person', req.admin.id, '2FA_DISABLED', {}, req.ip);
  res.json({ success: true });
});
authRouter.use('/2fa', twoFactorRouter);

// Invite Code Management (admin-only, for registration links)
authRouter.get('/invites', requireAuth, (req: any, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Nur für Administratoren.' });
  const invites = db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all();
  res.json(invites);
});

authRouter.post('/invite', requireAuth, (req: any, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Nur für Administratoren.' });
  try {
    const { role, maxUses, needsApproval } = z.object({
      role: z.enum(['admin', 'member']).default('member'),
      maxUses: z.number().int().min(1).max(100).default(5),
      needsApproval: z.boolean().default(false),
    }).parse(req.body);
    const code = createInviteCode();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const info = db.prepare('INSERT INTO invites (code, role, max_uses, expires_at, created_by, needs_approval) VALUES (?, ?, ?, ?, ?, ?)')
      .run(code, role, maxUses, expiresAt, req.admin.username, needsApproval ? 1 : 0);
    const invite = db.prepare('SELECT * FROM invites WHERE id = ?').get(info.lastInsertRowid);
    logAudit('admin', req.admin.id, 'INVITE_CREATED', { code, role, maxUses }, req.ip);
    res.json(invite);
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Fehler beim Erstellen' });
  }
});

authRouter.delete('/invite/:id', requireAuth, (req: any, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Nur für Administratoren.' });
  const result = db.prepare('DELETE FROM invites WHERE id = ?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Einladung nicht gefunden' });
  res.json({ success: true });
});



