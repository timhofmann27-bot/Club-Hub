import { Router } from 'express';
import { db, encrypt, decrypt, getTeamDb } from '../db/index.ts';
import { contextTeamId, DEFAULT_TEAM_ID } from '../db/teams.ts';
import { getAccountsDb } from '../db/accounts.ts';
import { JWT_SECRET, teamContext } from './session.ts';
export { db, encrypt, decrypt };
import { SPORT_TYPE_KEYS } from '../lib/eventTypes.ts';
import { readEventTypes } from '../services/eventTypeService.ts';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { API_RATE_LIMIT_ANON_MAX, API_RATE_LIMIT_USER_MAX, API_RATE_LIMIT_WINDOW_MS, buildApiRateLimitKey, isUserRateLimitKey } from '../lib/apiRateLimit.ts';
import { buildLoginRateLimitKey, buildTwoFactorRateLimitKey } from '../lib/authIdentifiers.ts';

export const apiRouter = Router();

// Zuerst das Team festlegen: Alles danach greift über `db` darauf zu.
apiRouter.use(teamContext);

export { JWT_SECRET, isProd, requireAccount, requireAuth, requirePersonAuth, requireFinance, requireFullAdmin, resolveSession, issueSession, clearSessionCookies, revokeRequestTokens } from './session.ts';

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

export function logAudit(userType: string | null, userId: number | null, action: string, details: object, ipAddress: string | undefined) {
  // Ohne Team (z. B. unbekannter Anmeldename) ins Protokoll des Betreibers.
  (contextTeamId() ? db : getAccountsDb()).prepare('INSERT INTO audit_log (user_type, user_id, action, details, ip_address) VALUES (?, ?, ?, ?, ?)')
    .run(userType, userId, action, JSON.stringify(details), ipAddress || null);
}

/** Level und Rangliste kann jeder Verein ausschalten (Einstellungen → Verein). Punkte laufen unsichtbar weiter. */
export function levelsEnabled(): boolean {
  return db.prepare("SELECT value FROM system_settings WHERE key = 'levels_enabled'").pluck().get() !== '0';
}

/** Punkte pro Anlass nur einmal – sonst bringt Abgeben und erneutes Übernehmen jedes Mal welche. */
export function awardXPOnce(personId: number, reason: 'rating' | 'checklist', refId: number, amount: number) {
  if (!personId) return;
  const first = db.prepare('INSERT OR IGNORE INTO xp_awards (person_id, reason, ref_id) VALUES (?, ?, ?)').run(personId, reason, refId);
  if (first.changes === 1) awardXP(personId, amount);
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

  if (newLevel > oldLevel && levelsEnabled()) {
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
    getTeamDb(DEFAULT_TEAM_ID).prepare('SELECT 1').get();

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

/**
 * Hat die Person ein App-Konto? Nur solche Personen können eingeladen werden und antworten –
 * öffentliche Einladungslinks gibt es nicht mehr. SQL-Ausdruck erwartet den
 * Alias `p` für persons.
 */
export const HAS_APP_ACCOUNT_SQL = 'p.has_account = 1';

export function personHasAppAccount(personId: number): boolean {
  return !!db.prepare(`SELECT 1 FROM persons p WHERE p.id = ? AND ${HAS_APP_ACCOUNT_SQL}`).get(personId);
}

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
  // Nur gelungene zählen: Eine ganze Mannschaft meldet sich im selben WLAN an.
  max: 30,
  skipFailedRequests: true,
  message: { error: 'Zu viele Registrierungsversuche. Bitte in einer Stunde erneut versuchen.' },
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
  accountSettingsSchema,
  setupProfileSchema,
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

/** Bilder lädt der Browser ohne eigene Kopfzeilen; das Team steht deshalb in der Adresse. */
export const withTeam = (url: string): string => {
  const team = contextTeamId();
  return team && team !== DEFAULT_TEAM_ID ? `${url}?team=${team}` : url;
};
