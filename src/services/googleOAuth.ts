import crypto from 'crypto';
import jwt from 'jsonwebtoken';

/**
 * Google-Anmeldung über den Authorization-Code-Flow (mit PKCE + nonce).
 *
 * Bewusst ohne Googles JavaScript-Schaltfläche: Auf der Login-Seite wird
 * nichts von Google geladen. Erst ein Klick auf „Mit Google …“ leitet weiter.
 * Dafür braucht der Server Client-ID UND Client-Secret (nur aus Env).
 */
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export const GOOGLE_CALLBACK_PATH = '/api/public/auth/google/callback';

export interface GoogleConfig { clientId: string; clientSecret: string }
export interface GoogleIdentity { sub: string; email: string | null; name: string | null }
export interface GoogleFlow {
  state: string;
  nonce: string;
  verifier: string;
  /** Gesetzt = Konto verknüpfen, sonst anmelden. */
  linkAccountId?: number;
  /** Zugangsschlüssel aus /register?code=…, damit er den Umweg übersteht. */
  code?: string;
  /** Nach der Anmeldung zu „Konto löschen“. */
  toDeletion?: boolean;
}

/** null = nicht eingerichtet; dann blendet der Client alles zu Google aus. */
export function getGoogleConfig(env: NodeJS.ProcessEnv = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const random = () => crypto.randomBytes(32).toString('base64url');

export function createGoogleFlow(extra: Pick<GoogleFlow, 'linkAccountId' | 'code' | 'toDeletion'> = {}): GoogleFlow {
  return { state: random(), nonce: random(), verifier: random(), ...extra };
}

export function buildGoogleAuthUrl(config: GoogleConfig, redirectUri: string, flow: GoogleFlow): string {
  const url = new URL(AUTH_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

/**
 * Prüft die Angaben im ID-Token. Die Signatur muss hier nicht geprüft werden:
 * Das Token kommt direkt per TLS vom Google-Token-Endpunkt, nie vom Browser
 * (OpenID Connect Core 3.1.3.7, Punkt 6).
 */
export function readIdentity(idToken: unknown, clientId: string, nonce: string, now = Date.now()): GoogleIdentity {
  const claims = typeof idToken === 'string' ? jwt.decode(idToken) as Record<string, unknown> | null : null;
  if (!claims || typeof claims !== 'object') throw new Error('ID-Token fehlt');
  if (!ISSUERS.includes(String(claims.iss))) throw new Error('Falscher Aussteller');
  if (claims.aud !== clientId) throw new Error('Token gehört zu einer anderen App');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) throw new Error('Token abgelaufen');
  if (claims.nonce !== nonce) throw new Error('Nonce stimmt nicht');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('Google-ID fehlt');
  return {
    sub: claims.sub,
    email: typeof claims.email === 'string' && claims.email_verified === true ? claims.email : null,
    name: typeof claims.name === 'string' ? claims.name : null,
  };
}

export async function exchangeGoogleCode(config: GoogleConfig, redirectUri: string, code: string, flow: GoogleFlow): Promise<GoogleIdentity> {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: flow.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Token-Endpunkt antwortet mit ${res.status}`);
  const data = await res.json() as { id_token?: unknown };
  return readIdentity(data.id_token, config.clientId, flow.nonce);
}

/**
 * Kurzlebige, signierte Cookies für den Ablauf. Eigener abgeleiteter Schlüssel,
 * damit so ein Token nie als Sitzungs-Token durchgehen kann.
 */
const sealKey = (secret: string, purpose: string) =>
  crypto.createHmac('sha256', secret).update(`google-oauth:${purpose}`).digest('hex');

export function seal(payload: object, secret: string, purpose: 'flow' | 'signup'): string {
  return jwt.sign({ data: payload }, sealKey(secret, purpose), { expiresIn: '10m' });
}

export function unseal<T>(token: unknown, secret: string, purpose: 'flow' | 'signup'): T | null {
  if (typeof token !== 'string') return null;
  try {
    return (jwt.verify(token, sealKey(secret, purpose)) as { data: T }).data;
  } catch {
    return null;
  }
}
