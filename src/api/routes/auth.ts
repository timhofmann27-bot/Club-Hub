import bcrypt from '../bcryptCompat.ts';
import { Router } from 'express';
import { db, encrypt, decrypt } from '../../db/index.ts';
import crypto from 'crypto';
import { z } from 'zod';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { getWebAuthnContext, encodeUserHandle, decodeUserHandle, getPlatformAuthenticatorSelection } from '../../lib/webauthnServer.ts';
import { JWT_SECRET, isProd, logAudit, requireAuth, requirePersonAuth, revokeRequestTokens, awardXP, loginLimiter, webAuthnOptionsLimiter, registrationLimiter as registerLimiter, decodeBase32, generateHOTP, verifyTOTP, generateSecretBase32, isSuspiciousIP, issuePersonSession } from '../helpers.ts';
import { loginSchema } from '../schemas.ts';
import jwt from 'jsonwebtoken';
import { findAdminForLogin, findPersonForLogin } from '../../lib/loginLookup.ts';
import { buildLoginRateLimitKey, buildTwoFactorRateLimitKey, normalizeLoginIdentifier, type LoginMode } from '../../lib/authIdentifiers.ts';

export const authRouter = Router();

const genericLoginError = 'Ungültige Anmeldedaten oder Account gesperrt.';
const dummyPasswordHash = '$2b$10$nkb9SQMHLeA/foGAs9YTFOjejDYBjPi9bCny5WJSPrnvK.1z.Kzu2';

authRouter.post('/login', loginLimiter, async (req, res) => {
  try {
    const { username, password } = loginSchema.parse(req.body);
    console.log(`[Login] Attempt for username: ${username}`);
    const user = findAdminForLogin(db, username) as any;

    if (!user) {
      console.warn(`[Login] User not found: ${username}`);
      logAudit('admin', null, 'LOGIN_FAILED', { reason: 'user_not_found', username }, req.ip);
      await bcrypt.compare(password, dummyPasswordHash);
      return res.status(401).json({ error: genericLoginError });
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      console.warn(`[Login] Account locked for user: ${username}`);
      logAudit('admin', user.id, 'LOGIN_FAILED', { reason: 'account_locked' }, req.ip);
      return res.status(401).json({ error: genericLoginError });
    }

    if (!(await bcrypt.compare(password, user.password_hash))) {
      console.warn(`[Login] Invalid password for user: ${username}`);
      const attempts = (user.failed_login_attempts || 0) + 1;
      if (attempts >= 5) {
        const lockedUntil = new Date(Date.now() + 30 * 60000).toISOString();
        db.prepare('UPDATE admin_users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(attempts, lockedUntil, user.id);
        logAudit('admin', user.id, 'LOGIN_FAILED', { reason: 'account_locked_after_attempts' }, req.ip);
        return res.status(401).json({ error: genericLoginError });
      } else {
        db.prepare('UPDATE admin_users SET failed_login_attempts = ? WHERE id = ?').run(attempts, user.id);
        logAudit('admin', user.id, 'LOGIN_FAILED', { reason: 'invalid_password' }, req.ip);
        return res.status(401).json({ error: genericLoginError });
      }
    }

    // Two-Factor Authentication Gate
    if (user.totp_secret) {
      const tempToken = jwt.sign({ id: user.id, username: user.username, temp: true }, JWT_SECRET, { expiresIn: '5m' });
      console.log(`[Login] 2FA required for user: ${username}`);
      return res.json({ twoFactorRequired: true, tempToken });
    }

    // Success - Reset counters
    console.log(`[Login] Success for user: ${username}`);
    db.prepare('UPDATE admin_users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);

    // IP Login Warning Check
    try {
      const pastLogins = db.prepare("SELECT ip_address FROM audit_log WHERE user_type = 'admin' AND user_id = ? AND action = 'LOGIN_SUCCESS' ORDER BY timestamp DESC LIMIT 20").all(user.id) as { ip_address: string | null }[];
      const pastIPs = pastLogins.map(l => l.ip_address).filter((ip): ip is string => !!ip);
      if (pastIPs.length > 0 && isSuspiciousIP(req.ip || '', pastIPs)) {
        logAudit('admin', user.id, 'SUSPICIOUS_LOGIN_IP', { currentIP: req.ip, pastIPs }, req.ip);
        
        const allAdminUsers = db.prepare("SELECT id FROM admin_users").all() as { id: number }[];
        for (const ad of allAdminUsers) {
          db.prepare(`
            INSERT INTO notifications (user_type, user_id, title, message, link)
            VALUES ('admin', ?, ?, ?, ?)
          `).run(
            ad.id,
            '⚠️ Verdächtiger Login erkannt',
            `Ein Login auf dem Admin-Account von @${user.username} wurde von einer neuen IP-Adresse (${req.ip}) registriert.`,
            '/settings'
          );
        }
      }
    } catch (ipErr) {
      console.error('Error in login IP alert check:', ipErr);
    }

    const token = jwt.sign({ id: user.id, username: user.username, v: 1 }, JWT_SECRET, { expiresIn: '24h' });
    res.clearCookie('vereinsrunde_person_token', {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/'
    });
    res.cookie('vereinsrunde_admin_token', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60 * 1000,
      priority: 'high'
    });
    loginLimiter.resetKey(buildLoginRateLimitKey(req.ip, username));
    logAudit('admin', user.id, 'LOGIN_SUCCESS', { username }, req.ip);
    res.json({ success: true, token, role: 'admin' });
  } catch (e) {
    console.error(`[Login] Error: ${e instanceof Error ? e.message : 'Unknown'}`);
    res.status(400).json({ error: 'Ungültige Eingabedaten' });
  }
});

authRouter.post('/login/2fa', loginLimiter, (req, res) => {
  try {
    const { code, tempToken } = z.object({
      code: z.string().length(6),
      tempToken: z.string().min(20).max(2048)
    }).parse(req.body);

    let decoded: any;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
      if (!decoded.temp) throw new Error('Invalid temporary token');
    } catch (err) {
      return res.status(401).json({ error: 'Der Anmeldesitzungsschlüssel ist abgelaufen oder ungültig.' });
    }

    const user = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(decoded.id) as any;
    if (!user || !user.totp_secret) {
      return res.status(401).json({ error: 'Ungültige Anmeldedaten.' });
    }

    // Account Lock Check
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      logAudit('admin', user.id, 'LOGIN_FAILED', { reason: 'account_locked_2fa' }, req.ip);
      return res.status(429).json({ error: 'Account ist gesperrt.' });
    }

    if (!verifyTOTP(code, user.totp_secret)) {
      console.warn(`[Login] Invalid TOTP 2FA code for user: ${user.username}`);
      const attempts = (user.failed_login_attempts || 0) + 1;
      if (attempts >= 5) {
        const lockedUntil = new Date(Date.now() + 30 * 60000).toISOString();
        db.prepare('UPDATE admin_users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(attempts, lockedUntil, user.id);
        logAudit('admin', user.id, 'LOGIN_FAILED', { reason: 'account_locked_after_2fa_attempts' }, req.ip);
        return res.status(429).json({ error: 'Ungültiger Code. Account gesperrt.' });
      } else {
        db.prepare('UPDATE admin_users SET failed_login_attempts = ? WHERE id = ?').run(attempts, user.id);
        logAudit('admin', user.id, 'LOGIN_FAILED', { reason: 'invalid_2fa_code' }, req.ip);
        return res.status(401).json({ error: 'Ungültiger Authentifizierungscode.' });
      }
    }

    // Success - Reset counters
    console.log(`[Login 2FA] Success for user: ${user.username}`);
    db.prepare('UPDATE admin_users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);

    // IP Login Warning Check
    try {
      const pastLogins = db.prepare("SELECT ip_address FROM audit_log WHERE user_type = 'admin' AND user_id = ? AND action = 'LOGIN_SUCCESS' ORDER BY timestamp DESC LIMIT 20").all(user.id) as { ip_address: string | null }[];
      const pastIPs = pastLogins.map(l => l.ip_address).filter((ip): ip is string => !!ip);
      if (pastIPs.length > 0 && isSuspiciousIP(req.ip || '', pastIPs)) {
        logAudit('admin', user.id, 'SUSPICIOUS_LOGIN_IP', { currentIP: req.ip, pastIPs }, req.ip);
        
        const allAdminUsers = db.prepare("SELECT id FROM admin_users").all() as { id: number }[];
        for (const ad of allAdminUsers) {
          db.prepare(`
            INSERT INTO notifications (user_type, user_id, title, message, link)
            VALUES ('admin', ?, ?, ?, ?)
          `).run(
            ad.id,
            '⚠️ Verdächtiger Login erkannt',
            `Ein Login auf dem Admin-Account von @${user.username} wurde von einer neuen IP-Adresse (${req.ip}) registriert.`,
            '/settings'
          );
        }
      }
    } catch (ipErr) {
      console.error('Error in login IP alert check:', ipErr);
    }

    const token = jwt.sign({ id: user.id, username: user.username, v: 1 }, JWT_SECRET, { expiresIn: '24h' });
    res.clearCookie('vereinsrunde_person_token', {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/'
    });
    res.cookie('vereinsrunde_admin_token', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      // Must match the token's own 24h lifetime. A shorter cookie only
      // dropped the session an hour after a 2FA login while the token was
      // still valid — 2FA users got logged out sooner than everyone else.
      maxAge: 24 * 60 * 60 * 1000,
      priority: 'high'
    });
    loginLimiter.resetKey(buildTwoFactorRateLimitKey(req.ip, tempToken));
    logAudit('admin', user.id, 'LOGIN_SUCCESS', { username: user.username }, req.ip);
    // Also return token in body for web clients that keep a local fallback
    res.json({ success: true, token, role: 'admin' });
  } catch (e: any) {
    res.status(400).json({ error: e.errors?.[0]?.message || 'Ungültige Eingabedaten' });
  }
});

type WebAuthnDbCredential = {
  id: string;
  user_type: 'admin' | 'person';
  user_id: number;
  public_key: string;
  counter: number;
  transports: string | null;
};

function storeWebAuthnChallenge(params: { userType?: 'admin' | 'person'; userId?: number; username?: string; challenge: string; purpose: 'registration' | 'authentication' }) {
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM webauthn_challenges WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare(`
    INSERT INTO webauthn_challenges (user_type, user_id, username, challenge, purpose, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(params.userType || null, params.userId || null, params.username || null, params.challenge, params.purpose, expiresAt);
}

function consumeWebAuthnChallenge(params: { userType?: 'admin' | 'person'; userId?: number; username?: string; challenge: string; purpose: 'registration' | 'authentication' }) {
  const row = db.prepare(`
    SELECT id FROM webauthn_challenges
    WHERE challenge = ? AND purpose = ?
      AND COALESCE(user_type, '') = COALESCE(?, '')
      AND COALESCE(user_id, 0) = COALESCE(?, 0)
      AND COALESCE(username, '') = COALESCE(?, '')
      AND expires_at > ?
    ORDER BY id DESC LIMIT 1
  `).get(params.challenge, params.purpose, params.userType || null, params.userId || null, params.username || null, new Date().toISOString()) as any;
  if (!row) return false;
  db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').run(row.id);
  return true;
}

function getAuthenticatedWebAuthnUser(req: any): { userType: 'admin' | 'person'; userId: number; username: string; displayName: string } | null {
  if (req.role === 'admin' && req.admin?.id) {
    const admin = db.prepare('SELECT id, username FROM admin_users WHERE id = ?').get(req.admin.id) as any;
    if (!admin) return null;
    return { userType: 'admin', userId: admin.id, username: admin.username, displayName: admin.username };
  }
  if ((req.role === 'member' || req.role === 'person') && req.person?.id) {
    const person = db.prepare('SELECT id, username, name FROM persons WHERE id = ?').get(req.person.id) as any;
    if (!person) return null;
    const username = person.username || person.name;
    return { userType: 'person', userId: person.id, username, displayName: person.name || username };
  }
  return null;
}

function findLoginUser(username: string, accountType: LoginMode): { userType: 'admin' | 'person'; userId: number; username: string; displayName: string } | null {
  if (accountType === 'admin') {
    const admin = findAdminForLogin(db, username) as any;
    return admin ? { userType: 'admin', userId: admin.id, username: admin.username, displayName: admin.username } : null;
  }

  const person = findPersonForLogin(db, username) as any;
  return person
    ? { userType: 'person', userId: person.id, username: person.username || person.name, displayName: person.name || person.username }
    : null;
}

const webAuthnLoginSchema = z.object({
  username: z.string().transform(normalizeLoginIdentifier).pipe(z.string().min(1).max(50)),
  accountType: z.enum(['member', 'admin']),
});

function issueWebAuthnSession(req: any, res: any, userType: 'admin' | 'person', userId: number) {
  if (userType === 'admin') {
    const admin = db.prepare('SELECT id, username FROM admin_users WHERE id = ?').get(userId) as any;
    if (!admin) throw new Error('Admin not found');
    // SECURITY: short-lived admin token (24h)
    const token = jwt.sign({ id: admin.id, username: admin.username, v: 1 }, JWT_SECRET, { expiresIn: '24h' });
    res.clearCookie('vereinsrunde_person_token', {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/'
    });
    res.cookie('vereinsrunde_admin_token', token, {
      httpOnly: true, secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60 * 1000,
      priority: 'high'
    });
    logAudit('admin', admin.id, 'LOGIN_SUCCESS', { method: 'webauthn' }, null);
    return { token, role: 'admin' };
  }
  const person = db.prepare('SELECT id, name FROM persons WHERE id = ?').get(userId) as any;
  if (!person) throw new Error('Person not found');
  
  const session = issuePersonSession(req, res, person.id, person.name);
  logAudit('person', person.id, 'LOGIN_SUCCESS', { method: 'webauthn' }, null);
  return { token: session.token, role: 'member' };
}

authRouter.post('/webauthn/register/options', requireAuth, async (req: any, res) => {
  try {
    const user = getAuthenticatedWebAuthnUser(req);
    if (!user) return res.status(401).json({ error: 'Nicht authentifiziert' });
    const ctx = getWebAuthnContext(req);
    const existing = db.prepare('SELECT id, transports FROM webauthn_credentials WHERE user_type = ? AND user_id = ?').all(user.userType, user.userId) as any[];
    const options = await generateRegistrationOptions({
      rpName: ctx.rpName,
      rpID: ctx.rpID,
      userID: Buffer.from(encodeUserHandle(user.userType, user.userId), 'utf8'),
      userName: user.username,
      userDisplayName: user.displayName,
      timeout: 60000,
      attestationType: 'none',
      excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined })),
      authenticatorSelection: getPlatformAuthenticatorSelection(),
    } as any);
    storeWebAuthnChallenge({ userType: user.userType, userId: user.userId, challenge: options.challenge, purpose: 'registration' });
    res.json(options);
  } catch (e: any) {
    console.error('[WebAuthn] registration options failed:', e);
    res.status(500).json({ error: 'Fingerabdruck-Registrierung konnte nicht vorbereitet werden.' });
  }
});

authRouter.post('/webauthn/register/verify', requireAuth, async (req: any, res) => {
  try {
    const user = getAuthenticatedWebAuthnUser(req);
    if (!user) return res.status(401).json({ error: 'Nicht authentifiziert' });
    const challenge = req.body?.challenge || req.body?.expectedChallenge;
    if (!challenge || !consumeWebAuthnChallenge({ userType: user.userType, userId: user.userId, challenge, purpose: 'registration' })) {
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
    db.prepare(`
      INSERT OR REPLACE INTO webauthn_credentials (id, user_type, user_id, public_key, counter, transports, label, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      cred.id,
      user.userType,
      user.userId,
      Buffer.from(cred.publicKey).toString('base64url'),
      cred.counter || 0,
      JSON.stringify(cred.transports || []),
      req.body?.label || 'Fingerabdruck / Passkey'
    );
    res.json({ success: true });
  } catch (e: any) {
    console.error('[WebAuthn] registration verify failed:', e);
    res.status(400).json({ error: 'Fingerabdruck konnte nicht aktiviert werden.' });
  }
});

// Lists the caller's own passkeys. Enrollment used to be offered only via a
// one-shot confirm() right after login, so a user who dismissed it once had no
// way back in. The settings UI needs this to show what is registered.
authRouter.get('/webauthn/credentials', requireAuth, (req: any, res) => {
  const user = getAuthenticatedWebAuthnUser(req);
  if (!user) return res.status(401).json({ error: 'Nicht authentifiziert' });
  const credentials = db.prepare(`
    SELECT id, label, created_at, last_used_at
    FROM webauthn_credentials
    WHERE user_type = ? AND user_id = ?
    ORDER BY created_at DESC
  `).all(user.userType, user.userId);
  res.json({ credentials });
});

authRouter.delete('/webauthn/credentials/:id', requireAuth, (req: any, res) => {
  const user = getAuthenticatedWebAuthnUser(req);
  if (!user) return res.status(401).json({ error: 'Nicht authentifiziert' });
  // Scope the delete to the caller — never trust the id alone.
  const result = db.prepare(
    'DELETE FROM webauthn_credentials WHERE id = ? AND user_type = ? AND user_id = ?'
  ).run(req.params.id, user.userType, user.userId);
  if (result.changes === 0) return res.status(404).json({ error: 'Fingerabdruck nicht gefunden.' });
  logAudit(user.userType, user.userId, 'WEBAUTHN_CREDENTIAL_REMOVED', { credentialId: req.params.id }, req.ip);
  res.json({ success: true });
});

authRouter.post('/webauthn/login/options', webAuthnOptionsLimiter, async (req, res) => {
  try {
    const { username, accountType } = webAuthnLoginSchema.parse(req.body);
    const ctx = getWebAuthnContext(req);
    const user = findLoginUser(username, accountType);
    if (!user) return res.status(404).json({ error: 'Kein eindeutiger Benutzer gefunden.' });

    const creds = db.prepare('SELECT id, transports FROM webauthn_credentials WHERE user_type = ? AND user_id = ?').all(user.userType, user.userId) as any[];
    if (creds.length === 0) return res.status(404).json({ error: 'Für diesen Benutzer ist noch kein Fingerabdruck eingerichtet.' });
    const allowCredentials = creds.map((c) => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined }));
    const options = await generateAuthenticationOptions({
      rpID: ctx.rpID,
      timeout: 60000,
      userVerification: 'required',
      allowCredentials,
    } as any);
    storeWebAuthnChallenge({ userType: user.userType, userId: user.userId, username, challenge: options.challenge, purpose: 'authentication' });
    res.json(options);
  } catch (e: any) {
    console.error('[WebAuthn] login options failed:', e);
    res.status(400).json({ error: 'Fingerabdruck-Login konnte nicht vorbereitet werden.' });
  }
});

authRouter.post('/webauthn/login/verify', loginLimiter, async (req, res) => {
  try {
    const { username, accountType } = webAuthnLoginSchema.parse(req.body);
    const challenge = req.body?.challenge || req.body?.expectedChallenge;
    if (!challenge) return res.status(400).json({ error: 'Fingerabdruck-Sitzung fehlt.' });

    const credentialId = req.body?.response?.id;
    const stored = db.prepare('SELECT * FROM webauthn_credentials WHERE id = ?').get(credentialId) as WebAuthnDbCredential | undefined;
    if (!stored) return res.status(401).json({ error: 'Unbekannter Fingerabdruck.' });

    const requestedUser = findLoginUser(username, accountType);
    if (!requestedUser || requestedUser.userType !== stored.user_type || requestedUser.userId !== stored.user_id) {
      return res.status(401).json({ error: 'Fingerabdruck passt nicht zu diesem Benutzer und Kontotyp.' });
    }
    if (!consumeWebAuthnChallenge({ userType: requestedUser.userType, userId: requestedUser.userId, username, challenge, purpose: 'authentication' })) {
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
    db.prepare('UPDATE webauthn_credentials SET counter = ?, last_used_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(verification.authenticationInfo?.newCounter || stored.counter || 0, stored.id);
    const session = issueWebAuthnSession(req, res, stored.user_type, stored.user_id);
    loginLimiter.resetKey(buildLoginRateLimitKey(req.ip, req.body?.username));
    res.json({ success: true, ...session });
  } catch (e: any) {
    console.error('[WebAuthn] login verify failed:', e);
    res.status(400).json({ error: 'Fingerabdruck-Login fehlgeschlagen.' });
  }
});

authRouter.post('/logout', (req, res) => {
  // Revokes cookies AND the bearer — a session running purely on the
  // Authorization header used to survive logout untouched.
  revokeRequestTokens(req);
  logAudit('admin', null, 'LOGOUT', {}, req.ip);
  res.clearCookie('vereinsrunde_admin_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/'
  });
  res.clearCookie('vereinsrunde_person_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/'
  });
  res.json({ success: true });
});
authRouter.get('/check', requireAuth, (req: any, res) => {
  console.log(`[AuthCheck] Success for user: ${req.admin.username} (role: ${req.role})`);
  let avatar_url: string | null = null;
  let equipped_theme: string | null = null;
  let sync_token: string | null = null;
  try {
    if (req.role === 'admin') {
      const u = db.prepare('SELECT avatar_url FROM admin_users WHERE id = ?').get(req.admin.id) as any;
      avatar_url = u?.avatar_url || null;
    } else {
      const u = db.prepare('SELECT avatar_url, equipped_theme, sync_token FROM persons WHERE id = ?').get(req.admin.id) as any;
      avatar_url = u?.avatar_url || null;
      equipped_theme = u?.equipped_theme || null;
      sync_token = u?.sync_token || null;
    }
  } catch (e) {
    // ignore
  }
  res.json({
    user: { id: req.admin.id, username: req.admin.username, role: req.role, avatar_url, equipped_theme, sync_token },
  });
});

// Invite Code Management (admin-only, for registration links)
authRouter.get('/invites', requireAuth, (req: any, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Nur für Administratoren.' });
  const invites = db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all();
  res.json(invites);
});

authRouter.post('/invite', requireAuth, (req: any, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Nur für Administratoren.' });
  try {
    const { role, maxUses } = z.object({
      role: z.enum(['admin', 'member']).default('member'),
      maxUses: z.number().int().min(1).max(100).default(5),
    }).parse(req.body);
    const code = crypto.randomBytes(12).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16).toUpperCase();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const info = db.prepare('INSERT INTO invites (code, role, max_uses, expires_at, created_by) VALUES (?, ?, ?, ?, ?)')
      .run(code, role, maxUses, expiresAt, req.admin.username);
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



