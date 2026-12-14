export type LoginMode = 'member' | 'admin';

export function normalizeLoginIdentifier(value: string): string {
  return value.normalize('NFKC').trim();
}

/**
 * Canonical comparison key for login identifiers. JavaScript's Unicode case
 * conversion covers non-ASCII letters that SQLite's built-in NOCASE collation
 * intentionally does not.
 */
export function canonicalizeLoginIdentifier(value: string): string {
  return normalizeLoginIdentifier(value).toLocaleLowerCase('und');
}

export function buildLoginRateLimitKey(ip: string | undefined, identifier: unknown): string {
  const value = typeof identifier === 'string' ? identifier : '';
  return `${ip || ''}::${canonicalizeLoginIdentifier(value)}`;
}

export function buildTwoFactorRateLimitKey(ip: string | undefined, tempToken: unknown): string {
  const value = typeof tempToken === 'string' ? tempToken : '';
  return `${ip || ''}::2fa::${value}`;
}

export function resolvePreferredLoginMode(value: string | null): LoginMode {
  return value === 'admin' ? 'admin' : 'member';
}
