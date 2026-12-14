import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { db, logAudit, requireAuth, requireFullAdmin } from '../helpers.ts';
import { findAdminForLogin, findPersonForLogin } from '../../lib/loginLookup.ts';
import { canonicalizeLoginIdentifier, normalizeLoginIdentifier } from '../../lib/authIdentifiers.ts';
import { strongPassword } from '../schemas.ts';
import bcrypt from '../bcryptCompat.ts';

export const passwordResetRouter = Router();
const identitySchema = z.object({
  mode: z.enum(['admin', 'member']),
  username: z.string().transform(normalizeLoginIdentifier).pipe(z.string().min(1).max(50)),
});
type Identity = z.infer<typeof identitySchema>;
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
    keyGenerator: (req) => `${scope}:account:${digest(String(req.body?.mode || '') + ':' + canonicalizeLoginIdentifier(typeof req.body?.username === 'string' ? req.body.username.slice(0, 100) : ''))}` });
  return [byIp, byName];
}
function account(mode: Identity['mode'], username: string): { id: number; username: string; password_hash: string | null; deleted_at?: string | null } | undefined {
  const row = mode === 'admin' ? findAdminForLogin(db, username) : findPersonForLogin(db, username);
  return row as { id: number; username: string; password_hash: string | null; deleted_at?: string | null } | undefined;
}

passwordResetRouter.post('/request', ...limits('request'), (req, res) => {
  const parsed = identitySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten' });
  const { mode, username } = parsed.data;
  const target = account(mode, username);
  if (target?.password_hash && (mode === 'admin' || !target.deleted_at)) {
    db.transaction(() => {
      db.prepare("UPDATE password_reset_requests SET status = 'superseded', code_hash = NULL WHERE mode = ? AND account_id = ? AND status IN ('pending', 'approved')").run(mode, target.id);
      db.prepare("INSERT INTO password_reset_requests (mode, account_id, username, status, requested_at) VALUES (?, ?, ?, 'pending', ?)")
        .run(mode, target.id, target.username || username, now());
      const admins = db.prepare('SELECT id FROM admin_users').all() as { id: number }[];
      for (const admin of admins) {
        db.prepare("INSERT INTO notifications (user_type, user_id, title, message, link) VALUES ('admin', ?, ?, ?, ?)")
          .run(admin.id, 'Passwort-Zurücksetzung angefragt', 'Eine neue Anfrage wartet auf Prüfung.', '/password-reset-requests');
      }
      logAudit(mode === 'admin' ? 'admin' : 'person', target.id, 'PASSWORD_RESET_REQUESTED', { mode }, req.ip);
    })();
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.json(genericRequest);
});

passwordResetRouter.post('/complete', ...limits('complete'), async (req, res) => {
  const parsed = identitySchema.extend({
    code: z.string().min(20).max(128),
    newPassword: strongPassword,
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ungültige Eingabedaten oder zu schwaches Passwort' });
  const { mode, username, code, newPassword } = parsed.data;
  const target = account(mode, username);
  if (!target?.password_hash) return res.status(401).json(genericComplete);
  // Hash before entering the SQLite write transaction to avoid blocking all
  // other writes during bcrypt. The code check and password update are atomic.
  try {
  const newHash = await bcrypt.hash(newPassword, 12);
  const succeeded = db.transaction(() => {
    const row = db.prepare("SELECT id, code_hash, expires_at, attempts FROM password_reset_requests WHERE mode = ? AND account_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1")
      .get(mode, target.id) as { id: number; code_hash: string; expires_at: string; attempts: number } | undefined;
    if (!row) return false;
    if (Date.parse(row.expires_at) <= Date.now()) {
      db.prepare("UPDATE password_reset_requests SET status = 'expired', code_hash = NULL WHERE id = ?").run(row.id);
      return false;
    }
    const providedHash = Buffer.from(digest(code), 'hex');
    const expectedHash = Buffer.from(row.code_hash, 'hex');
    if (expectedHash.length !== providedHash.length || !crypto.timingSafeEqual(providedHash, expectedHash)) {
      const attempts = row.attempts + 1;
      db.prepare("UPDATE password_reset_requests SET attempts = ?, status = CASE WHEN ? >= 5 THEN 'expired' ELSE status END, code_hash = CASE WHEN ? >= 5 THEN NULL ELSE code_hash END WHERE id = ?")
        .run(attempts, attempts, attempts, row.id);
      logAudit(mode === 'admin' ? 'admin' : 'person', target.id, 'PASSWORD_RESET_CODE_FAILED', { mode, requestId: row.id, attempts }, req.ip);
      return false;
    }
    const table = mode === 'admin' ? 'admin_users' : 'persons';
    const condition = mode === 'member' ? ' AND deleted_at IS NULL' : '';
    const update = db.prepare(`UPDATE ${table} SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ? AND password_hash IS NOT NULL${condition}`)
      .run(newHash, target.id);
    if (update.changes !== 1) return false;
    db.prepare("UPDATE password_reset_requests SET status = 'used', code_hash = NULL, completed_at = ? WHERE id = ? AND status = 'approved'")
      .run(now(), row.id);
    logAudit(mode === 'admin' ? 'admin' : 'person', target.id, 'PASSWORD_RESET_COMPLETED', { mode, requestId: row.id }, req.ip);
    return true;
  })();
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
  const requests = db.prepare(`
    SELECT id, mode, username, status, requested_at AS requestedAt,
           approved_at AS approvedAt, expires_at AS expiresAt,
           completed_at AS completedAt, attempts
    FROM password_reset_requests ORDER BY id DESC LIMIT 100
  `).all();
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ requests });
});

passwordResetRouter.post('/requests/:id/approve', (req: any, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Ungültige Anfrage' });
  // Generate before entering the transaction; only the digest is stored.
  const code = crypto.randomBytes(24).toString('base64url');
  const expiry = new Date(Date.now() + 15 * 60_000).toISOString();
  const result = db.transaction(() => {
    const row = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(id) as any;
    if (!row || row.status !== 'pending') return false;
    if (Date.parse(row.requested_at) < Date.now() - 24 * 60 * 60_000) {
      db.prepare("UPDATE password_reset_requests SET status = 'expired' WHERE id = ?").run(id);
      return false;
    }
    const accountTable = row.mode === 'admin' ? 'admin_users' : 'persons';
    const activeOnly = row.mode === 'member' ? ' AND deleted_at IS NULL' : '';
    const target = db.prepare(`SELECT id, password_hash FROM ${accountTable} WHERE id = ?${activeOnly}`).get(row.account_id) as any;
    if (!target?.password_hash) {
      db.prepare("UPDATE password_reset_requests SET status = 'expired' WHERE id = ?").run(id);
      return false;
    }
    db.prepare("UPDATE password_reset_requests SET status = 'approved', code_hash = ?, attempts = 0, approved_at = ?, expires_at = ?, reviewed_by_admin_id = ? WHERE id = ? AND status = 'pending'")
      .run(digest(code), now(), expiry, req.admin.id, id);
    logAudit('admin', req.admin.id, 'PASSWORD_RESET_APPROVED', { requestId: id, mode: row.mode, accountId: row.account_id }, req.ip);
    return true;
  })();
  if (!result) return res.status(409).json({ error: 'Anfrage nicht mehr verfügbar' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ code, expiresAt: expiry });
});

passwordResetRouter.post('/requests/:id/reject', (req: any, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Ungültige Anfrage' });
  const changed = db.transaction(() => {
    const row = db.prepare('SELECT mode, account_id FROM password_reset_requests WHERE id = ? AND status = ?').get(id, 'pending') as any;
    if (!row) return false;
    db.prepare("UPDATE password_reset_requests SET status = 'rejected', code_hash = NULL, reviewed_by_admin_id = ? WHERE id = ? AND status = 'pending'").run(req.admin.id, id);
    logAudit('admin', req.admin.id, 'PASSWORD_RESET_REJECTED', { requestId: id, mode: row.mode, accountId: row.account_id }, req.ip);
    return true;
  })();
  if (!changed) return res.status(409).json({ error: 'Anfrage nicht mehr verfügbar' });
  return res.json({ success: true });
});
