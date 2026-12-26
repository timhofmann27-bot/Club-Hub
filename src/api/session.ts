import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { db } from '../db/index.ts';
import { currentTeamId, DEFAULT_TEAM_ID } from '../db/teams.ts';
import { accountOfPerson, getAccount, isSessionRevoked, personOfAccount, revokeSession, type Account } from '../services/accountService.ts';

/**
 * Sitzungen. Ein Token nennt nur das Konto; Mitgliedschaft und Admin-Rolle
 * werden bei jeder Anfrage im aktuellen Team nachgesehen.
 */
export const JWT_SECRET = (process.env.JWT_SECRET || process.env.SESSION_SECRET) as string;
if (!JWT_SECRET) {
  console.error('FATAL ERROR: JWT_SECRET (or SESSION_SECRET) is not set in environment variables.');
  process.exit(1);
}
export const isProd = process.env.NODE_ENV === 'production';

export const SESSION_COOKIE = 'club_hub_session';
/** Cookies der Version mit getrennten Konten; gelten weiter und werden ersetzt. */
const LEGACY_COOKIES = ['vereinsrunde_admin_token', 'vereinsrunde_person_token'];
const DAY = 24 * 60 * 60;
const cookieOptions = { httpOnly: true, secure: isProd, sameSite: 'lax' as const, path: '/' };

export interface Session {
  account: Account;
  person: { id: number; name: string };
  /** Eintrag in admin_users, wenn das Mitglied in diesem Team Admin ist. */
  admin: { id: number; username: string } | null;
  token: string;
  /** Token erneuern: älter als ein Tag oder altes Format. */
  stale: boolean;
}

function bearerToken(req: any): string | null {
  const header = req.headers?.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
}

const tokensOf = (req: any): string[] =>
  [bearerToken(req), ...[SESSION_COOKIE, ...LEGACY_COOKIES].map((name) => req.cookies?.[name])]
    .filter((t): t is string => typeof t === 'string' && !!t);

function accountOf(claims: any): Account | undefined {
  // Zwischenschritt der 2FA-Anmeldung ist keine Sitzung.
  if (claims.temp) return undefined;
  if (claims.type === 'account') return getAccount(Number(claims.aid));
  // Alte Tokens kennen nur den ursprünglichen Verein.
  if (currentTeamId() !== DEFAULT_TEAM_ID) return undefined;
  if (claims.type === 'person') return accountOfPerson(Number(claims.id));
  if (claims.type === undefined && typeof claims.username === 'string') {
    const admin = db.prepare('SELECT person_id FROM admin_users WHERE id = ? AND username = ?').get(Number(claims.id), claims.username) as { person_id: number | null } | undefined;
    return admin?.person_id ? accountOfPerson(admin.person_id) : undefined;
  }
  return undefined;
}

function sessionFrom(token: string): Session | null {
  let claims: any;
  try {
    claims = jwt.verify(token, JWT_SECRET);
  } catch {
    return null; // abgelaufen oder gefälscht
  }
  const account = accountOf(claims);
  if (!account || (claims.iat ?? 0) < account.sessions_valid_from || isSessionRevoked(token)) return null;
  const personId = personOfAccount(account.id);
  const person = personId && db.prepare('SELECT id, name FROM persons WHERE id = ? AND deleted_at IS NULL').get(personId) as { id: number; name: string } | undefined;
  if (!person) return null;
  const admin = db.prepare('SELECT id, username FROM admin_users WHERE person_id = ? ORDER BY id LIMIT 1').get(person.id) as { id: number; username: string } | undefined;
  return { account, person, admin: admin ?? null, token, stale: claims.type !== 'account' || Date.now() / 1000 > claims.iat + DAY };
}

/**
 * Sitzung der Anfrage. Ein ungültiges Token verdrängt nie ein gültiges: Eine
 * abgelaufene Kopie im Browser-Speicher darf das Cookie nicht aushebeln.
 */
export function resolveSession(req: any): Session | null {
  for (const token of new Set(tokensOf(req))) {
    const session = sessionFrom(token);
    if (session) return session;
  }
  return null;
}

/** Neue Sitzung: Mitglieder 30 Tage, Admins 7 Tage – jeweils ab der letzten Nutzung. */
export function issueSession(res: any, accountId: number): { token: string; role: 'admin' | 'member' } {
  const personId = personOfAccount(accountId);
  const isAdmin = !!personId && !!db.prepare('SELECT 1 FROM admin_users WHERE person_id = ?').get(personId);
  const seconds = (isAdmin ? 7 : 30) * DAY;
  const token = jwt.sign({ type: 'account', aid: accountId }, JWT_SECRET, { expiresIn: seconds, jwtid: crypto.randomUUID() });
  for (const name of LEGACY_COOKIES) res.clearCookie(name, cookieOptions);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: seconds * 1000, priority: 'high' });
  return { token, role: isAdmin ? 'admin' : 'member' };
}

export function clearSessionCookies(res: any): void {
  for (const name of [SESSION_COOKIE, ...LEGACY_COOKIES]) res.clearCookie(name, cookieOptions);
}

/** Abmelden: sperrt jedes Token der Anfrage, Cookie wie Bearer. */
export function revokeRequestTokens(req: any): void {
  for (const token of new Set(tokensOf(req))) {
    try {
      const { exp } = jwt.verify(token, JWT_SECRET) as { exp?: number };
      if (exp) revokeSession(token, new Date(exp * 1000));
    } catch {
      // Ungültiges Token: nichts zu sperren.
    }
  }
}

/** Verlangt ein angemeldetes Mitglied des aktuellen Teams. */
export const requireAuth = (req: any, res: any, next: any) => {
  const session = resolveSession(req);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });
  const { account, person, admin } = session;
  req.account = { id: account.id, username: account.username };
  req.person = { id: person.id, name: person.name, type: 'person' };
  req.role = admin ? 'admin' : 'member';
  // Handler lesen auch bei Mitgliedern req.admin (Audit-Log, Autorname).
  req.admin = admin ?? { id: person.id, username: person.name };
  if (session.stale && !res.headersSent) {
    // Für Clients mit Kopie im Browser-Speicher auch als Header.
    res.setHeader('X-Session-Token', issueSession(res, account.id).token);
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
};

/** Früher ein eigener Weg für Mitglieder; seit den gemeinsamen Konten dasselbe. */
export const requirePersonAuth = requireAuth;

/** Nur Admins. Immer NACH requireAuth verwenden. */
export const requireFullAdmin = (req: any, res: any, next: any) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Nur für Administratoren zugänglich.' });
  next();
};
