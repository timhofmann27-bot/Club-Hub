/**
 * Lightweight CSRF protection for state-changing requests.
 *
 * Strategy:
 * - Issue a CSRF token cookie (NOT httpOnly, so JS can read it) on every
 *   safe (GET) request. Token = random 32 bytes hex.
 * - For state-changing requests (POST/PUT/PATCH/DELETE) require the same
 *   token in `X-CSRF-Token` header. Constant-time compare.
 * - Same-origin checks via Origin / Referer header when present.
 *
 * SECURITY NOTE: This file does NOT import any types or symbols from
 * 'express' at runtime, because the project's ESM loader does not expose
 * them as runtime exports. We annotate with JSDoc instead.
 *
 * @typedef {import('express').Request} Req
 * @typedef {import('express').Response} Res
 * @typedef {(req: Req, res: Res, next: (err?: any) => void) => void} Middleware
 */
import crypto from 'crypto';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_COOKIE = 'csrf_token';
const CSRF_HEADER = 'x-csrf-token';
const TOKEN_BYTES = 32;

const LOGIN_CSRF_BOOTSTRAP_PATHS = new Set([
  '/auth/login',
  '/auth/login/2fa',
  '/public/login',
]);

/** @param {Req} req @param {string} name */
function readCookie(req, name) {
  return req.cookies?.[name];
}

/** @param {string} a @param {string} b */
function timingSafeEqual(a, b) {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** @param {Req} req */
function isSameOrigin(req) {
  const origin = req.headers['origin'];
  const host = req.headers['host'];
  if (origin && host) {
    try {
      const o = new URL(origin);
      return o.host === host || `${o.hostname}:${o.port}` === host;
    } catch {
      return false;
    }
  }
  const referer = req.headers['referer'];
  if (referer && host) {
    try {
      const r = new URL(referer);
      return r.host === host;
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * @returns {Middleware}
 */
export function csrfProtection() {
  return (req, res, next) => {
    // Bearer-authenticated requests are exempt (browsers don't auto-attach
    // Authorization headers cross-origin, so no CSRF risk).
    if ((req.headers.authorization || '').startsWith('Bearer ')) {
      return next();
    }

    let token = readCookie(req, CSRF_COOKIE);
    if (!token) {
      token = crypto.randomBytes(TOKEN_BYTES).toString('hex');
      res.cookie(CSRF_COOKIE, token, {
        httpOnly: false,
        secure: true,
        sameSite: 'none',
        path: '/',
        maxAge: 24 * 60 * 60 * 1000,
      });
    }

    if (SAFE_METHODS.has(req.method)) {
      return next();
    }

    // Login must be able to bootstrap a fresh session even when the SPA was
    // loaded from service-worker/browser cache and no csrf_token cookie exists
    // yet. Keep cross-origin protection, but do not require the header on the
    // login endpoints themselves; the server sets auth cookies only after the
    // password/2FA handler succeeds. This prevents daily member lockouts caused
    // by stale cached clients while still blocking cross-site login posts.
    if (LOGIN_CSRF_BOOTSTRAP_PATHS.has(req.path)) {
      if (!isSameOrigin(req)) {
        return res.status(403).json({ error: 'Cross-origin Anfrage blockiert' });
      }
      return next();
    }

    if (!isSameOrigin(req)) {
      return res.status(403).json({ error: 'Cross-origin Anfrage blockiert' });
    }

    const provided = (req.headers[CSRF_HEADER] || '');
    if (!provided || !token || !timingSafeEqual(provided, token)) {
      return res.status(403).json({ error: 'CSRF-Token ungültig oder fehlt' });
    }

    next();
  };
}
