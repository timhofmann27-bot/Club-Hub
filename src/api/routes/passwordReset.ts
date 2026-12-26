import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { db, logAudit, requireAuth, requireFullAdmin } from '../helpers.ts';
import { getAccountsDb } from '../../db/accounts.ts';
import { currentTeamId, DEFAULT_TEAM_ID, runInTeam, type TeamId } from '../../db/teams.ts';
import { findAccountForLogin, membershipsOf, personOfAccount, setPassword, type Account } from '../../services/accountService.ts';
import { canonicalizeLoginIdentifier, normalizeLoginIdentifier } from '../../lib/authIdentifiers.ts';
import { strongPassword } from '../schemas.ts';
import bcrypt from '../bcryptCompat.ts';

export const passwordResetRouter = Router();
const identitySchema = z.object({
  username: z.string().transform(normalizeLoginIdentifier).pipe(z.string().min(1).max(50)),
});
const genericRequest = { message: 'Falls ein Konto existiert, wurde die Anfrage weitergeleitet.' };
const genericComplete = { error: 'Ungültiger oder abgelaufener Code.' };
const now = () => new Date().toISOString();
const digest = (code: string) => crypto.createHash('sha256').update(code).digest('hex');

// Separate per-IP and per-identifier ceilings: switching usernames must not
// bypass the IP cap, switching IPs must not bypass the account cap in this process.
function limits(scope: string) {
  const options = {
    windowMs: 15 * 60 * 1000,
    standardHeaders: 'draft-7' as const,
    legacyHeaders: false,
    message: { error: 'Zu viele Anfragen. Bitte später erneut versuchen.' },
  };
  const byIp = rateLimit({ ...options, limit: scope === 'request' ? 20 : 30,
    keyGenerator: (req) => `${scope}:ip:${ipKeyGenerator(req.ip || '127.0.0.1')}` });
  const byName = rateLimit({ ...options, limit: scope === 'request' ? 4 : 10,
    keyGenerator: (req) => `${scope}:account:${digest(canonicalizeLoginIdentifier(typeof req.body?.username === 'string' ? req.body.username.slice(0, 100) : ''))}` });
  return [byIp, byName];
}
function resettable(username: string): Account | undefined {
  const found = findAccountForLogin(username);
  return found?.password_hash ? found : undefined;
}

/**
 * Wer die Freigabe erteilt: bei genau einem Team dessen Admins. Ein Konto in
 * mehreren Teams (oder in keinem) gibt nur der Betreiber frei – sonst käme der
 * Admin des einen Teams an die Daten des anderen.
 */
function responsibleTeam(accountId: number): TeamId {
  const teams = membershipsOf(accountId);
  return teams.length === 1 ? teams[0].teamId : DEFAULT_TEAM_ID;
}

passwordResetRouter.post('/request', ...limits('request'), (req, res) => {
  const parsed = identitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten' });
  const { username } = parsed.data;
  const target = resettable(username);
  if (target) runInTeam(responsibleTeam(target.id), () => {
    const accounts = getAccountsDb();
    accounts.transaction(() => {
      accounts.prepare("UPDATE password_reset_requests SET status = 'superseded', code_hash = NULL WHERE account_id = ? AND status IN ('pending', 'approved')").run(target.id);
      accounts.prepare("INSERT INTO password_reset_requests (account_id, team_id, username, status, requested_at) VALUES (?, ?, ?, 'pending', ?)")
        .run(target.id, currentTeamId(), target.username, now());
      const admins = db.prepare('SELECT id FROM admin_users').all() as { id: number }[];
      for (const admin of admins) {
        db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('admin', ?, ?, ?, ?)")
          .run(admin.id, 'Passwort-Zurücksetzung angefragt', 'Eine neue Anfrage wartet auf Prüfung.', '/password-reset-requests');
      }
      logAudit('person', personOfAccount(target.id), 'PASSWORD_RESET_REQUESTED', {}, req.ip);
    })();
  });
  res.setHeader('Cache-Control', 'no-store');
  return res.json(genericRequest);
});

passwordResetRouter.post('/complete', ...limits('complete'), async (req, res) => {
  const parsed = identitySchema.extend({
    code: z.string().min(20).max(128),
    newPassword: strongPassword,
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten oder zu schwaches Passwort' });
  const { username, code, newPassword } = parsed.data;
  const target = resettable(username);
  if (!target) return res.status(401).json(genericComplete);
  // Hash before entering the SQLite write transaction to avoid blocking all
  // other writes during bcrypt. The code check and password update are atomic.
  try {
  const newHash = await bcrypt.hash(newPassword, 12);
  const accounts = getAccountsDb();
  const team = responsibleTeam(target.id);
  const succeeded = runInTeam(team, () => accounts.transaction(() => {
    // Nur Freigaben des Teams, das jetzt noch zuständig ist.
    const row = accounts.prepare("SELECT id, code_hash, expires_at, attempts FROM password_reset_requests WHERE account_id = ? AND team_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1")
      .get(target.id, team) as { id: number; code_hash: string; expires_at: string; attempts: number } | undefined;
    if (!row) return false;
    if (Date.parse(row.expires_at) <= Date.now()) {
      accounts.prepare("UPDATE password_reset_requests SET status = 'expired', code_hash = NULL WHERE id = ?").run(row.id);
      return false;
    }
    const providedHash = Buffer.from(digest(code), 'hex');
    const expectedHash = Buffer.from(row.code_hash, 'hex');
    if (expectedHash.length !== providedHash.length || !crypto.timingSafeEqual(providedHash, expectedHash)) {
      const attempts = row.attempts + 1;
      accounts.prepare("UPDATE password_reset_requests SET attempts = ?, status = CASE WHEN ? >= 5 THEN 'expired' ELSE status END, code_hash = CASE WHEN ? >= 5 THEN NULL ELSE code_hash END WHERE id = ?")
        .run(attempts, attempts, attempts, row.id);
      logAudit('person', personOfAccount(target.id), 'PASSWORD_RESET_CODE_FAILED', { requestId: row.id, attempts }, req.ip);
      return false;
    }
    setPassword(target.id, newHash);
    accounts.prepare("UPDATE password_reset_requests SET status = 'used', code_hash = NULL, completed_at = ? WHERE id = ? AND status = 'approved'")
      .run(now(), row.id);
    logAudit('person', personOfAccount(target.id), 'PASSWORD_RESET_COMPLETED', { requestId: row.id }, req.ip);
    return true;
  })());
  if (!succeeded) return res.status(401).json(genericComplete);
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ success: true });
  } catch {
    // Never log a thrown exception with request input attached (the code is a secret).
    return res.status(500).json({ error: 'Ein interner Fehler ist aufgetreten.' });
  }
});

// Admin review endpoints are behind both guards, including linked member
// accounts only when requireAuth has positively resolved an admin identity.
passwordResetRouter.use('/requests', requireAuth, requireFullAdmin);
passwordResetRouter.get('/requests', (_req, res) => {
  const requests = getAccountsDb().prepare(`
    SELECT id, username, status, requested_at AS requestedAt,
           approved_at AS approvedAt, expires_at AS expiresAt,
           completed_at AS completedAt, attempts
    FROM password_reset_requests WHERE team_id = ? ORDER BY id DESC LIMIT 100
  `).all(currentTeamId());
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ requests });
});

passwordResetRouter.post('/requests/:id/approve', (req: any, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Ungültige Anfrage' });
  // Generate before entering the transaction; only the digest is stored.
  const code = crypto.randomBytes(24).toString('base64url');
  const expiry = new Date(Date.now() + 15 * 60_000).toISOString();
  const accounts = getAccountsDb();
  const result = accounts.transaction(() => {
    const row = accounts.prepare('SELECT * FROM password_reset_requests WHERE id = ? AND team_id = ?').get(id, currentTeamId()) as any;
    if (!row || row.status !== 'pending') return false;
    if (Date.parse(row.requested_at) < Date.now() - 24 * 60 * 60_000) {
      accounts.prepare("UPDATE password_reset_requests SET status = 'expired' WHERE id = ?").run(id);
      return false;
    }
    accounts.prepare("UPDATE password_reset_requests SET status = 'approved', code_hash = ?, attempts = 0, approved_at = ?, expires_at = ?, reviewed_by_admin_id = ? WHERE id = ? AND status = 'pending'")
      .run(digest(code), now(), expiry, req.admin.id, id);
    logAudit('admin', req.admin.id, 'PASSWORD_RESET_APPROVED', { requestId: id, accountId: row.account_id }, req.ip);
    return true;
  })();
  if (!result) return res.status(409).json({ error: 'Anfrage nicht mehr verfügbar' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ code, expiresAt: expiry });
});

passwordResetRouter.post('/requests/:id/reject', (req: any, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Ungültige Anfrage' });
  const accounts = getAccountsDb();
  const changed = accounts.transaction(() => {
    const row = accounts.prepare('SELECT account_id FROM password_reset_requests WHERE id = ? AND status = ? AND team_id = ?').get(id, 'pending', currentTeamId()) as any;
    if (!row) return false;
    accounts.prepare("UPDATE password_reset_requests SET status = 'rejected', code_hash = NULL, reviewed_by_admin_id = ? WHERE id = ? AND status = 'pending'").run(req.admin.id, id);
    logAudit('admin', req.admin.id, 'PASSWORD_RESET_REJECTED', { requestId: id, accountId: row.account_id }, req.ip);
    return true;
  })();
  if (!changed) return res.status(409).json({ error: 'Anfrage nicht mehr verfügbar' });
  return res.json({ success: true });
});
