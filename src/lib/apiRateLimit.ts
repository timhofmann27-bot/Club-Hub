import jwt from 'jsonwebtoken';

/**
 * Allgemeines API-Limit (pro 15 Minuten).
 *
 * Früher zählte es nur pro IP (200). Mitglieder im selben WLAN – Vereinsheim,
 * Aktion vor Ort, Mobilfunk-CGNAT – teilten sich damit ein Budget, und ein
 * einziger Dashboard-Aufruf kostet schon 15–20 Anfragen. Angemeldete Nutzer
 * zählen deshalb über ihr (geprüftes!) Token, anonyme Anfragen weiter pro IP.
 * Login-/Registrierungs-Limits sind davon unabhängig und bleiben streng.
 */
export const API_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const API_RATE_LIMIT_USER_MAX = 600;
export const API_RATE_LIMIT_ANON_MAX = 200;

interface RateLimitRequest {
  ip?: string;
  cookies?: Record<string, string | undefined>;
  headers?: Record<string, string | string[] | undefined>;
}

function verifiedSubject(token: unknown, secret: string): string | null {
  if (typeof token !== 'string' || !token) return null;
  try {
    const decoded = jwt.verify(token, secret) as any;
    const isAccount = decoded?.type === 'account';
    const id = Number(isAccount ? decoded.aid : decoded?.id);
    if (!Number.isInteger(id) || id <= 0) return null;
    if (isAccount) return `account:${id}`;
    return decoded?.type === 'person' ? `person:${id}` : `admin:${id}`;
  } catch {
    // Abgelaufen oder gefälscht: zählt wie anonym (pro IP).
    return null;
  }
}

/**
 * Schlüssel für das API-Limit: `account:<id>` (bei alten Tokens
 * `admin:<id>` / `person:<id>`) bei gültigem Token (Cookie oder `Authorization: Bearer`), sonst `ip:<ip>`.
 */
export function buildApiRateLimitKey(req: RateLimitRequest, secret: string): string {
  const auth = req.headers?.authorization;
  const bearer = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : undefined;
  for (const token of [req.cookies?.club_hub_session, req.cookies?.vereinsrunde_admin_token, req.cookies?.vereinsrunde_person_token, bearer]) {
    const subject = verifiedSubject(token, secret);
    if (subject) return subject;
  }
  return `ip:${req.ip || ''}`;
}

export function isUserRateLimitKey(key: string): boolean {
  return key.startsWith('account:') || key.startsWith('admin:') || key.startsWith('person:');
}
