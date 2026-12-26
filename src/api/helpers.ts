import { Router } from 'express';
import bcrypt from './bcryptCompat.ts';
import jwt from 'jsonwebtoken';
import { db, encrypt, decrypt } from '../db/index.ts';
export { db, encrypt, decrypt };
import { SPORT_TYPE_KEYS } from '../lib/eventTypes.ts';
import { readEventTypes } from '../services/eventTypeService.ts';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { getWebAuthnContext, encodeUserHandle, decodeUserHandle, getPlatformAuthenticatorSelection } from '../lib/webauthnServer.ts';
import QRCode from 'qrcode';
import { API_RATE_LIMIT_ANON_MAX, API_RATE_LIMIT_USER_MAX, API_RATE_LIMIT_WINDOW_MS, buildApiRateLimitKey, isUserRateLimitKey } from '../lib/apiRateLimit.ts';
import { buildLoginRateLimitKey, buildTwoFactorRateLimitKey, normalizeLoginIdentifier } from '../lib/authIdentifiers.ts';
// Eine einzige Definition fuer den Routen-Link — siehe Kommentar in schemas.ts.
import { routeLinkSchema } from './schemas.ts';

export const apiRouter = Router();

export const JWT_SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET;
if (!JWT_SECRET) {
  console.error('FATAL ERROR: JWT_SECRET (or SESSION_SECRET) is not set in environment variables.');
  process.exit(1);
}

export const isProd = process.env.NODE_ENV === 'production';

// Request ID middleware for tracing
apiRouter.use((req: any, res: any, next: any) => {
  req.requestId = crypto.randomUUID();
  res.setHeader('X-Request-ID', req.requestId);
  next();
});

// Global error handler - never leak internal errors
apiRouter.use((err: any, req: any, res: any, next: any) => {
  console.error(`[${req.requestId}] Error:`, err.message);
  res.status(500).json({
    error: 'Ein interner Fehler ist aufgetreten.',
    requestId: req.requestId
  });
});

// Content-Type validation middleware – only enforce JSON when a body is sent.
// Action-style endpoints (approve, mark-read, claim) often send no body and
// must still be allowed.
apiRouter.use((req: any, res: any, next: any) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.path !== '/health') {
    const contentLength = req.get('Content-Length');
    const hasBody = contentLength && Number(contentLength) > 0;
    if (hasBody) {
      const contentType = req.get('Content-Type') || '';
      const isJson = contentType.includes('application/json');
      const isMultipart = contentType.includes('multipart/form-data');
      const isMedia = contentType.startsWith('image/') || contentType.startsWith('video/') || contentType.startsWith('application/octet-stream');
      
      if (!isJson && !isMultipart && !isMedia) {
        return res.status(415).json({ error: 'Content-Type must be application/json or valid media type' });
      }
    }
  }
  next();
});

// Token blacklist for revocation
db.exec(`
  CREATE TABLE IF NOT EXISTS token_blacklist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// Audit log table
db.exec(`
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    user_type TEXT,
    user_id INTEGER,
    action TEXT NOT NULL,
    details TEXT,
    ip_address TEXT
  )
`);

export function logAudit(userType: string | null, userId: number | null, action: string, details: object, ipAddress: string | undefined) {
  db.prepare('INSERT INTO audit_log (user_type, user_id, action, details, ip_address) VALUES (?, ?, ?, ?, ?)')
    .run(userType, userId, action, JSON.stringify(details), ipAddress || null);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function awardXP(personId: number, amount: number) {
  if (!personId) return;
  // Ein einzelnes atomares UPDATE liefert den neuen XP-Stand (verhindert
  // Lost Updates bei parallelen Awards und spart den zweiten SELECT-Commit).
  const row = db.prepare(`
    UPDATE persons SET xp = xp + ? WHERE id = ?
    RETURNING xp, name
  `).get(amount, personId) as { xp: number; name: string } | undefined;
  if (!row) return;
  const newXp = row.xp || 0;
  const oldXp = newXp - amount;

  const oldLevel = Math.floor(oldXp / 100) + 1;
  const newLevel = Math.floor(newXp / 100) + 1;

  if (newLevel > oldLevel) {
    db.prepare(`
      INSERT INTO notifications (user_type, user_id, title, message, link)
      VALUES ('person', ?, ?, ?, ?)
    `).run(
      personId,
      'Level-up!',
      `Herzlichen Glückwunsch! Du hast Level ${newLevel} erreicht!`,
      '/profil'
    );
  }
}

// --- RATE LIMITING ---
// General API Rate Limiter – angemeldete Nutzer pro Konto, anonym pro IP
// (Begründung in src/lib/apiRateLimit.ts). Der Schlüssel wird einmal pro
// Anfrage berechnet und für max + keyGenerator wiederverwendet.
const apiKeyFor = (req: any): string => {
  if (!req._apiRateLimitKey) req._apiRateLimitKey = buildApiRateLimitKey(req, JWT_SECRET as string);
  return req._apiRateLimitKey;
};
const apiLimiter = rateLimit({
  windowMs: API_RATE_LIMIT_WINDOW_MS,
  max: (req: any) => (isUserRateLimitKey(apiKeyFor(req)) ? API_RATE_LIMIT_USER_MAX : API_RATE_LIMIT_ANON_MAX),
  keyGenerator: apiKeyFor,
  skip: (req: any) => req.path === '/health',
  message: { error: 'Zu viele Anfragen. Bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
});
apiRouter.use(apiLimiter);

// Health check endpoint
// SECURITY: minimal response only — no uptime/memory. The previous
// implementation leaked process.uptime() (lets attackers time restarts)
// and process.memoryUsage() (DoS / version fingerprinting). Internal
// monitoring should use /health/ready and /health/live which are kept
// here for ops but should be exposed only on a private network.
apiRouter.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

apiRouter.get('/health/ready', (req, res) => {
  // Readiness check - verifies all dependencies
  try {
    // Check database connection
    db.prepare('SELECT 1').get();

    res.json({
      status: 'ready',
      timestamp: new Date().toISOString(),
      checks: {
        database: 'ok'
      }
    });
  } catch (err) {
    res.status(503).json({
      status: 'not_ready',
      timestamp: new Date().toISOString(),
      checks: {
        database: 'error'
      }
    });
  }
});

apiRouter.get('/health/live', (req, res) => {
  // Liveness check - is the process alive?
  res.json({
    status: 'alive',
    timestamp: new Date().toISOString(),
    pid: process.pid
  });
});

// --- AUTH MIDDLEWARE ---
const isTokenBlacklisted = (token: string): boolean => {
  const tokenHash = hashToken(token);
  const blacklisted = db.prepare('SELECT 1 FROM token_blacklist WHERE token_hash = ?').get(tokenHash);
  return !!blacklisted;
};

/**
 * Resolves the admin/person token candidates for a request.
 *
 * Cookies are the primary session. A Bearer header (mobile/APK clients that
 * mirror the token into localStorage) may override them — but ONLY when it
 * actually verifies.
 *
 * This guard is load-bearing: jwt.decode() checks neither signature nor exp,
 * so blindly promoting the header let a long-dead localStorage token evict a
 * still-valid cookie. The subsequent jwt.verify() then failed and the user was
 * bounced to the login screen while their real session was alive — which is
 * why admins had to re-enter their password roughly once a day, and why
 * WebAuthn enrollment (requireAuth) answered 401 instead of registering.
 */
export function resolveAuthTokens(req: any): { adminToken?: string; personToken?: string } {
  let adminToken = req.cookies?.vereinsrunde_admin_token;
  let personToken = req.cookies?.vereinsrunde_person_token;

  const authHeader = req.headers?.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7);
    try {
      const verified = jwt.verify(bearer, JWT_SECRET) as any;
      if (verified?.type === 'person') personToken = bearer;
      else adminToken = bearer;
    } catch {
      // Expired or forged bearer: keep whatever the cookies hold.
    }
  }

  return { adminToken, personToken };
}

const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
// Renew once the token is past its halfway point. Re-issuing on every single
// request would rewrite the cookie constantly for no benefit.
const ADMIN_SESSION_RENEW_BELOW_MS = 12 * 60 * 60 * 1000;

/**
 * Sliding session for admins: an admin who keeps using the app stays signed in.
 *
 * The admin token is deliberately short-lived (24h). Without renewal that
 * deadline fires mid-use and forces a password entry roughly once a day. Here
 * the clock restarts on activity, so only real inactivity ends the session.
 *
 * The fresh token also goes out as X-Session-Token for clients that keep a
 * bearer copy in localStorage — otherwise their mirrored token would expire
 * while the cookie stayed alive.
 */
function renewAdminSessionIfStale(res: any, decoded: any): void {
  if (!decoded?.exp || !decoded.id) return;
  if (res.headersSent) return;

  const remainingMs = decoded.exp * 1000 - Date.now();
  if (remainingMs <= 0 || remainingMs > ADMIN_SESSION_RENEW_BELOW_MS) return;

  // Rebuild the payload explicitly — reusing `decoded` would carry the old
  // iat/exp and collide with expiresIn.
  const fresh = jwt.sign(
    { id: decoded.id, username: decoded.username, v: 1 },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
  res.cookie('vereinsrunde_admin_token', fresh, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: ADMIN_SESSION_TTL_MS,
    priority: 'high',
  });
  // The response now carries a session token in a header — make sure no proxy
  // or service worker stores it.
  res.setHeader('X-Session-Token', fresh);
  res.setHeader('Cache-Control', 'no-store');
}

export const requireAuth = (req: any, res: any, next: any) => {
  // Support both HttpOnly cookies and Authorization headers for web fallbacks
  const { adminToken, personToken } = resolveAuthTokens(req);

  // 1) Try admin token first (full admin role)
  if (adminToken) {
    if (isTokenBlacklisted(adminToken)) {
      console.warn(`[requireAuth] Admin token is blacklisted. Path: ${req.path}`);
      return res.status(401).json({ error: 'Token has been revoked' });
    }
    try {
      const decoded = jwt.verify(adminToken, JWT_SECRET) as any;
      // NEU: type-Check — Person-Tokens dürfen NICHT als Admin-Token durchgehen
      if (decoded.type === 'person') {
        console.warn(`[requireAuth] Person-Token im adminToken-Slot abgewiesen. User id: ${decoded.id}, Path: ${req.path}`);
        // fall through, nicht return next() — lass den personToken-Block unten entscheiden
      } else {
        const liveAdmin = db.prepare('SELECT id, username FROM admin_users WHERE id = ? AND username = ?')
          .get(decoded.id, decoded.username) as { id: number; username: string } | undefined;
        if (!liveAdmin) {
          console.warn(`[requireAuth] Admin account no longer exists. User id: ${decoded.id}, Path: ${req.path}`);
          // fall through so a valid person token (if any) can still be evaluated
        } else {
          req.admin = liveAdmin;
          req.adminToken = adminToken;
          req.role = 'admin';
          renewAdminSessionIfStale(res, decoded);
          return next();
        }
      }
    } catch (err) {
      console.error(`[requireAuth] Admin token verification failed. Error: ${err instanceof Error ? err.message : 'Unknown'}`);
      // fall through to try person token
    }
  }

  // 2) Try person token (member role — limited access enforced per-route via requireFullAdmin)
  if (personToken) {
    if (isTokenBlacklisted(personToken)) {
      console.warn(`[requireAuth] Person token is blacklisted. Path: ${req.path}`);
      return res.status(401).json({ error: 'Token has been revoked' });
    }
    try {
      const decoded = jwt.verify(personToken, JWT_SECRET) as { id: number; name: string; type: string };
      if (decoded.type !== 'person') throw new Error('Not a person token');
      const livePerson = db.prepare('SELECT id FROM persons WHERE id = ? AND deleted_at IS NULL').get(decoded.id) as { id: number } | undefined;
      if (!livePerson) {
        console.warn(`[requireAuth] Person account no longer exists. User id: ${decoded.id}, Path: ${req.path}`);
        return res.status(401).json({ error: 'Unauthorized' });
      }
      req.person = decoded;
      req.personToken = personToken;

      // NEU: Auto-Promote wenn Person zu einem Admin-Account verlinkt ist
      const adminLink = db.prepare('SELECT id, username FROM admin_users WHERE person_id = ?').get(decoded.id) as { id: number; username: string } | undefined;
      if (adminLink) {
        req.admin = { id: adminLink.id, username: adminLink.username };
        req.role = 'admin';
      } else {
        // Synthesize an admin-shaped context so existing handlers (audit logs, etc.)
        // that read req.admin.id / req.admin.username keep working for member users.
        req.admin = { id: decoded.id, username: decoded.name };
        req.role = 'member';
      }
      return next();
    } catch (err) {
      console.error(`[requireAuth] Person token verification failed. Error: ${err instanceof Error ? err.message : 'Unknown'}`);
    }
  }

  console.warn(`[requireAuth] No valid auth cookie. Path: ${req.path}`);
  return res.status(401).json({ error: 'Unauthorized' });
};

// Restricts a route to true admins only. Use AFTER requireAuth.
export const requireFullAdmin = (req: any, res: any, next: any) => {
  if (req.role !== 'admin') {
    return res.status(403).json({ error: 'Nur für Administratoren zugänglich.' });
  }
  next();
};

/**
 * Hat die Person ein App-Konto (Passwort, Google-Login oder verknüpfter
 * Admin)? Nur solche Personen können eingeladen werden und antworten –
 * öffentliche Einladungslinks gibt es nicht mehr. SQL-Ausdruck erwartet den
 * Alias `p` für persons.
 */
export const HAS_APP_ACCOUNT_SQL =
  '(p.password_hash IS NOT NULL OR p.google_id IS NOT NULL OR EXISTS (SELECT 1 FROM admin_users a WHERE a.person_id = p.id))';

export function personHasAppAccount(personId: number): boolean {
  return !!db.prepare(`SELECT 1 FROM persons p WHERE p.id = ? AND ${HAS_APP_ACCOUNT_SQL}`).get(personId);
}

export const requirePersonAuth = (req: any, res: any, next: any) => {
  const { adminToken, personToken } = resolveAuthTokens(req);

  if (personToken) {
    if (isTokenBlacklisted(personToken)) {
      return res.status(401).json({ error: 'Token has been revoked' });
    }
    try {
      const decoded = jwt.verify(personToken, JWT_SECRET) as { id: number; name: string; type: string };
      if (decoded.type !== 'person') throw new Error('Not a person token');
      // Gelöschte Konten (Grabstein) haben keinen Zugriff mehr
      const alive = db.prepare('SELECT 1 FROM persons WHERE id = ? AND deleted_at IS NULL').get(decoded.id);
      if (!alive) return res.status(401).json({ error: 'Unauthorized' });
      req.person = decoded;
      req.personToken = personToken;
      return next();
    } catch (err) {
      // fall through
    }
  }

  if (adminToken) {
    if (isTokenBlacklisted(adminToken)) {
      return res.status(401).json({ error: 'Token has been revoked' });
    }
    try {
      const decoded = jwt.verify(adminToken, JWT_SECRET) as { id: number; username: string; type?: string };
      if (decoded.type === 'person') throw new Error('Not an admin token');
      const admin = db.prepare('SELECT person_id FROM admin_users WHERE id = ?').get(decoded.id) as { person_id: number } | undefined;
      if (admin?.person_id) {
        req.person = { id: admin.person_id, name: decoded.username, type: 'person' };
        req.adminToken = adminToken;
        return next();
      }
    } catch (err) {
      // fall through
    }
  }

  res.status(401).json({ error: 'Unauthorized' });
};

// --- RATE LIMITING ---
// SECURITY: Key the login limiter on IP + username. Express-rate-limit
// defaults to IP only, which means an attacker can rotate across 5 known
// usernames and get 25 attempts per window. We key on the *combination*
// so that attempts against the same account from any IP all count, but
// brute-forcing the username space from one IP is also limited.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each (IP + username) to 5 login requests per `window`
  // SECURITY: keep this indistinguishable from a normal failed login.
  // A distinct lockout/rate-limit message becomes a username-enumeration oracle.
  message: { error: 'Ungültige Anmeldedaten oder Account gesperrt.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req: any) => req.body?.tempToken
    ? buildTwoFactorRateLimitKey(req.ip, req.body.tempToken)
    : buildLoginRateLimitKey(req.ip, req.body?.username),
});

// A WebAuthn login costs two requests (options + verify). Putting the strict
// loginLimiter on both spent two of the five allowed attempts per try, so the
// third fingerprint attempt was rejected as "Ungültige Anmeldedaten" even
// though nothing was wrong. Only /verify is a real authentication attempt;
// /options just mints a challenge. It still needs a limit of its own because
// it answers 404 for unknown users and would otherwise enable enumeration.
export const webAuthnOptionsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: 'Zu viele Anfragen. Bitte später erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req: any) => buildLoginRateLimitKey(req.ip, req.body?.username),
});

export const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // Limit each IP to 5 registration requests per hour
  message: { error: 'Zu viele Registrierungsversuche. Bitte in einer Stunde erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false
});

export const registrationRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // Limit each IP to 10 registration requests per hour
  message: { error: 'Zu viele Anfragen. Bitte in einer Stunde erneut versuchen.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false
});

// --- SCHEMAS ---
// Zentrale Quelle ist src/api/schemas.ts (bleibt DB-frei und damit in Tests
// ohne native Bindings nutzbar). Hier nur re-exportiert, damit bestehende
// Importe aus helpers.ts weiter funktionieren und es keine zweite Variante gibt.
export {
  sanitizeText,
  strongPassword,
  loginSchema,
  personSchema,
  inviteSchema,
  bulkInviteSchema,
  inviteToAllEventsSchema,
  respondSchema,
  settingsSchema,
  setupProfileSchema,
  registrationRequestSchema,
  registerWithCodeSchema,
  invitationStepSchema,
  checklistSchema,
  pollSchema,
  messageSchema,
} from './schemas.ts';


// --- TOTP HELPER LOGIC (RFC 6238 / RFC 4226) ---
export function decodeBase32(base32Str: string): Buffer {
  const base32chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleanStr = base32Str.replace(/=+$/, '').toUpperCase().replace(/\s/g, '');
  let bits = '';
  for (let i = 0; i < cleanStr.length; i++) {
    const val = base32chars.indexOf(cleanStr[i]);
    if (val === -1) {
      throw new Error('Invalid Base32 character: ' + cleanStr[i]);
    }
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.substring(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function generateHOTP(secretBuffer: Buffer, counter: number): string {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac('sha1', secretBuffer);
  hmac.update(counterBuffer);
  const hmacResult = hmac.digest();
  const offset = hmacResult[hmacResult.length - 1] & 0xf;
  const code =
    ((hmacResult[offset] & 0x7f) << 24) |
    ((hmacResult[offset + 1] & 0xff) << 16) |
    ((hmacResult[offset + 2] & 0xff) << 8) |
    (hmacResult[offset + 3] & 0xff);
  const otp = code % 1000000;
  return otp.toString().padStart(6, '0');
}

export function verifyTOTP(token: string, secretBase32: string, window = 1): boolean {
  try {
    const secretBuffer = decodeBase32(secretBase32);
    const currentCounter = Math.floor(Date.now() / 1000 / 30);
    for (let i = -window; i <= window; i++) {
      if (generateHOTP(secretBuffer, currentCounter + i) === token) {
        return true;
      }
    }
  } catch (e) {
    console.error('Error verifying TOTP:', e);
  }
  return false;
}

export function generateSecretBase32(length = 20): string {
  const base32chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = crypto.randomBytes(length);
  let secret = '';
  for (let i = 0; i < bytes.length; i++) {
    secret += base32chars[bytes[i] % 32];
  }
  return secret;
}

// IP Alerting Helper
export function isSuspiciousIP(currentIP: string, pastIPs: string[]): boolean {
  if (!currentIP || pastIPs.length === 0) return false;
  if (pastIPs.includes(currentIP)) return false;
  const cleanCurrent = currentIP.replace(/^::ffff:/, '');
  const currentParts = cleanCurrent.split('.');
  if (currentParts.length === 4) {
    const currentPrefix = currentParts.slice(0, 2).join('.');
    for (const past of pastIPs) {
      const cleanPast = (past || '').replace(/^::ffff:/, '');
      const pastParts = cleanPast.split('.');
      if (pastParts.length === 4) {
        const pastPrefix = pastParts.slice(0, 2).join('.');
        if (currentPrefix === pastPrefix) {
          return false; // dynamic IP in same subnet prefix
        }
      }
    }
  }
  return true;
}

/**
 * Achievement-Fortschritt (Perfektions-Plan E2): liefert ALLE Katalog-Items
 * (verdiente UND offene) mit earned/progress/target, damit das Profil einen
 * echten Fortschritts-Balken zeigen kann („2/5 …“).
 */
export function calculateAchievementProgress(personId: number) {
  // Alle vergangenen positiven Teilnahmen
  const pastEvents = db.prepare(`
    SELECT e.id, e.date, e.type
    FROM invitees i
    JOIN events e ON i.event_id = e.id
    WHERE i.person_id = ? AND i.status = 'yes' AND e.date < datetime('now')
  `).all(personId) as { id: number; date: string; type: string }[];

  const totalAttended = pastEvents.length;
  const hikes = pastEvents.filter(e => e.type === 'wanderung').length;
  const sports = pastEvents.filter(e => SPORT_TYPE_KEYS.includes(e.type)).length;
  const demos = pastEvents.filter(e => e.type === 'demo').length;
  const spontaneous = pastEvents.filter(e => e.type === 'spontan').length;
  const earlyBird = pastEvents.some(e => {
    try {
      return new Date(e.date).getHours() <= 9;
    } catch {
      return false;
    }
  });

  // Zusage-Strähne (Dauerbrenner)
  const invitations = db.prepare(`
    SELECT i.status
    FROM invitees i
    JOIN events e ON i.event_id = e.id
    WHERE i.person_id = ? AND e.date < datetime('now')
    ORDER BY e.date DESC
  `).all(personId) as { status: string }[];

  let currentStreak = 0;
  let maxStreak = 0;
  for (const inv of invitations) {
    if (inv.status === 'yes') {
      currentStreak++;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else if (inv.status === 'no') {
      currentStreak = 0;
    }
  }

  const entry = (id: string, title: string, description: string, icon: string, progress: number, target: number) => ({
    id,
    title,
    description,
    icon,
    progress: Math.min(progress, target),
    target,
    earned: progress >= target,
  });

  // Erfolge zu Arten, die der Verein gar nicht nutzt, nur zeigen, wenn sie
  // schon erreicht sind (ein Fußballverein braucht keinen „Bergfex“).
  const activeTypes = new Set(readEventTypes(db).types.filter((t) => t.active).map((t) => t.key));
  const needs: Record<string, string[]> = {
    hiker: ['wanderung'], athlete: SPORT_TYPE_KEYS, activist: ['demo'], spontaneous: ['spontan'],
  };

  return [
    entry('first_step', 'Erster Schritt', 'An mindestens einer Aktion teilgenommen.', 'CheckCircle', totalAttended, 1),
    entry('rsvp_king', 'Zusagen-König', 'An mindestens 5 Aktionen teilgenommen.', 'Crown', totalAttended, 5),
    entry('veteran', 'Veteranen-Status', 'An mindestens 10 Aktionen teilgenommen.', 'ShieldCheck', totalAttended, 10),
    entry('hiker', 'Bergfex', 'An mindestens 3 Wanderungen teilgenommen.', 'Compass', hikes, 3),
    entry('athlete', 'Sportsfreund', 'An mindestens 3 Sportterminen teilgenommen.', 'Trophy', sports, 3),
    entry('activist', 'Demokrat', 'An mindestens 3 Demos teilgenommen.', 'Megaphone', demos, 3),
    entry('spontaneous', 'Spontan-Aktivist', 'An mindestens 3 Spontan-Events teilgenommen.', 'Zap', spontaneous, 3),
    entry('early_bird', 'Eisbrecher', 'An einer Aktion teilgenommen, die vor 09:00 Uhr startete.', 'Sun', earlyBird ? 1 : 0, 1),
    entry('streak_master', 'Dauerbrenner', 'Eine Zusage-Strähne von mindestens 3 Events in Folge.', 'Flame', maxStreak, 3),
  ].filter((a) => a.earned || !needs[a.id] || needs[a.id].some((key) => activeTypes.has(key)));
}

// Rückwärtskompatibel: nur die verdienten Achievements (Dashboard, /achievements/new).
export function calculateAchievementsForPerson(personId: number) {
  return calculateAchievementProgress(personId).filter(a => a.earned);
}

export function calculateRankForAchievements(count: number) {
  if (count <= 1) return { title: 'Rekrut', color: 'text-text-dim border-border' };
  if (count <= 3) return { title: 'Gefährte', color: 'text-success border-success/30 bg-success/5' };
  if (count <= 5) return { title: 'Veteran', color: 'text-warning border-warning/30 bg-warning/5' };
  return { title: 'Kommandant', color: 'text-accent border-accent/30 bg-accent/5' };
}

// Einfacher LRU-Cache für Geocoding-Ergebnisse (Nominatim-Aufruf wird nur
// einmal pro Ort ausgeführt, auch wenn mehrere Events denselben Ort haben).
const GEO_CACHE = new Map<string, { lat: number; lon: number } | null>();
const GEO_CACHE_MAX = 200;

export async function geocodeLocation(location: string): Promise<{ lat: number; lon: number } | null> {
  if (GEO_CACHE.has(location)) return GEO_CACHE.get(location)!;
  let result: { lat: number; lon: number } | null = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(location)}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Club-Hub/1.0' }, signal: controller.signal });
    const data = await res.json();
    if (data && data.length > 0) result = { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon) };
  } catch {}
  clearTimeout(timer);
  if (GEO_CACHE.size >= GEO_CACHE_MAX) GEO_CACHE.clear();
  GEO_CACHE.set(location, result);
  return result;
}

/**
 * Revokes every token a logout request carries.
 *
 * Blacklisting only req.cookies.* was not enough: when the session ran on the
 * Authorization header (localStorage copy) and the cookie was already gone,
 * logout revoked nothing at all and the client stayed authenticated until the
 * token expired on its own. Covers both cookies plus the bearer.
 */
export function revokeRequestTokens(req: any): void {
  const candidates = [
    req.cookies?.vereinsrunde_admin_token,
    req.cookies?.vereinsrunde_person_token,
    req.headers?.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null,
  ];

  for (const token of new Set(candidates.filter(Boolean))) {
    try {
      const decoded = jwt.decode(token) as { exp?: number } | null;
      // No exp means we cannot bound the blacklist row; such a token would
      // never be cleaned up, so skip it — it is not a valid session anyway.
      if (!decoded?.exp) continue;
      db.prepare('INSERT OR IGNORE INTO token_blacklist (token_hash, expires_at) VALUES (?, ?)')
        .run(hashToken(token), new Date(decoded.exp * 1000).toISOString());
    } catch {
      // Malformed token: nothing to revoke.
    }
  }
}

export function issuePersonSession(req: any, res: any, personId: number, personName: string) {
  // jti: Zwei Sitzungen aus derselben Sekunde wären sonst dasselbe Token – eine
  // Abmeldung (Sperrliste) würde beide beenden.
  const token = jwt.sign({ id: personId, name: personName, type: 'person', v: 1 }, JWT_SECRET, { expiresIn: '30d', jwtid: crypto.randomUUID() });
  // A person session must win over any stale admin cookie. Linked person
  // accounts are still promoted by requireAuth via their person token.
  res.clearCookie('vereinsrunde_admin_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/'
  });
  res.cookie('vereinsrunde_person_token', token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    priority: 'high'
  });
  return { token };
}

