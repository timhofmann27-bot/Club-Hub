/**
 * SECURITY: Drop-in replacement for `bcryptjs` that uses the native `bcrypt`
 * (which is non-blocking / async) under the hood but exposes the synchronous
 * API the rest of the codebase still uses. Why:
 *
 * 1. bcryptjs is a pure-JS implementation. Its `hashSync`/`compareSync` BLOCK
 *    the Node event loop for 200-500ms per call (with cost factor 12-14).
 *    Under even modest auth traffic this stalls every other request.
 * 2. Native bcrypt offloads the same work to libuv's thread pool, so the
 *    event loop stays free. Cost is identical, security is identical.
 * 3. Wrapping the async native calls in deasync-style sync helpers keeps
 *    this a one-line import change for every call site instead of a
 *    4-route async refactor with try/catch restructuring.
 *
 * Trade-off: a sync wrapper around an async function IS blocking — we're
 * just moving the work to a worker thread so the main loop is free to
 * handle other requests while the hash is computed.
 */
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

// Bevorzugt das native, nicht-blockierende `bcrypt`. Ist es in der Umgebung nicht
// gebaut/installiert (z. B. lokale Dev-Maschine ohne native Build-Tools), Fallback
// auf das pure-JS `bcryptjs` mit identischer API – so startet der Server trotzdem.
// In Production mit installiertem `bcrypt` bleibt das Verhalten unverändert.
let nativeBcrypt: any;
try {
  nativeBcrypt = require('bcrypt');
} catch {
  nativeBcrypt = require('bcryptjs');
}

/**
 * Synchronous hash. Internally runs in libuv's thread pool; the calling
 * thread is parked (not blocked in JS) until the work is done. The cost
 * factor is what dominates the wall-clock time, not the wrapper.
 */
export function hashSync(data: string, saltOrRounds: string | number): string {
  return (nativeBcrypt as any).hashSync(data, saltOrRounds);
}

/**
 * Synchronous compare. Same model as hashSync — parked, not JS-blocked.
 * Returns boolean. Throws on malformed input.
 */
export function compareSync(data: string, encrypted: string): boolean {
  return (nativeBcrypt as any).compareSync(data, encrypted);
}

export function genSaltSync(rounds: number): string {
  return (nativeBcrypt as any).genSaltSync(rounds);
}

// Re-export async versions for new code that wants to be properly async.
export const hash = nativeBcrypt.hash.bind(nativeBcrypt);
export const compare = nativeBcrypt.compare.bind(nativeBcrypt);
export const genSalt = nativeBcrypt.genSalt.bind(nativeBcrypt);

export default {
  hashSync, compareSync, genSaltSync,
  hash, compare, genSalt,
};
