export type WebAuthnUserType = 'admin' | 'person';

export interface WebAuthnContext {
  rpName: string;
  rpID: string;
  origin: string;
}

export interface RequestLikeForWebAuthn {
  protocol?: string;
  headers?: Record<string, string | string[] | undefined>;
  get?: (name: string) => string | undefined;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function stripPort(host: string): string {
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'));
  return host.split(':')[0];
}

export function getWebAuthnContext(req: RequestLikeForWebAuthn): WebAuthnContext {
  const forwardedHost = firstHeader(req.headers?.['x-forwarded-host']);
  const rawHost = forwardedHost || req.get?.('host') || 'localhost';
  const host = rawHost.split(',')[0].trim();
  const rpID = stripPort(host);

  const forwardedProto = firstHeader(req.headers?.['x-forwarded-proto']);
  const protocol = (forwardedProto || req.protocol || 'https').split(',')[0].trim();

  return {
    rpName: 'Vereinsrunde',
    rpID,
    origin: `${protocol}://${host}`,
  };
}

export function encodeUserHandle(userType: WebAuthnUserType, userId: number): string {
  return Buffer.from(`${userType}:${userId}`, 'utf8').toString('base64url');
}

export function getPlatformAuthenticatorSelection() {
  return {
    authenticatorAttachment: 'platform' as const,
    // 'discouraged' avoids conflicts with cloud-synced credential managers
    // (Samsung Pass, Google Password Manager) that often throw
    // "unknown error occurred while talking to the credential manager"
    // when asked to store a discoverable credential alongside platform auth.
    // We still keep userVerification:'required' so the fingerprint / device
    // unlock is still mandatory.
    residentKey: 'discouraged' as const,
    requireResidentKey: false,
    userVerification: 'required' as const,
  };
}

export function decodeUserHandle(userHandle: string | undefined | null): { userType: WebAuthnUserType; userId: number } | null {
  if (!userHandle) return null;
  try {
    const decoded = Buffer.from(userHandle, 'base64url').toString('utf8');
    const [userType, idText, extra] = decoded.split(':');
    const userId = Number(idText);
    if (extra !== undefined) return null;
    if (userType !== 'admin' && userType !== 'person') return null;
    if (!Number.isInteger(userId) || userId <= 0) return null;
    return { userType, userId };
  } catch {
    return null;
  }
}
