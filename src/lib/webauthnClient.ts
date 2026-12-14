import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { normalizeLoginIdentifier, type LoginMode } from './authIdentifiers';

const LAST_WEBAUTHN_USERNAME_KEY = 'jt_webauthn_username';

export async function isWebAuthnAvailable(): Promise<boolean> {
  try {
    return browserSupportsWebAuthn() && await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export function getLastWebAuthnUsername(): string {
  // Private-Browsing / Sandboxed Iframes können localStorage werfen
  try {
    return localStorage.getItem(LAST_WEBAUTHN_USERNAME_KEY) || '';
  } catch (e) {
    console.warn('[webauthn] getItem failed:', e);
    return '';
  }
}

export function rememberWebAuthnUsername(username: string) {
  if (!username.trim()) return;
  try {
    localStorage.setItem(LAST_WEBAUTHN_USERNAME_KEY, username.trim());
  } catch (e) {
    console.warn('[webauthn] setItem failed:', e);
  }
}

export async function registerPasskey(label = 'Fingerabdruck / Passkey'): Promise<void> {
  const optionsRes = await fetch('/api/auth/webauthn/register/options', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });
  const options = await optionsRes.json().catch(() => ({}));
  if (!optionsRes.ok) throw new Error(options.error || 'Fingerabdruck konnte nicht vorbereitet werden');

  const response = await startRegistration({ optionsJSON: options });
  const verifyRes = await fetch('/api/auth/webauthn/register/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ response, challenge: options.challenge, label }),
  });
  const result = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok || !result.success) throw new Error(result.error || 'Fingerabdruck konnte nicht aktiviert werden');
}

export interface PasskeyCredential {
  id: string;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
}

export async function listPasskeys(): Promise<PasskeyCredential[]> {
  const res = await fetch('/api/auth/webauthn/credentials', { credentials: 'include' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Fingerabdrücke konnten nicht geladen werden');
  return data.credentials || [];
}

export async function removePasskey(id: string): Promise<void> {
  const res = await fetch(`/api/auth/webauthn/credentials/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Fingerabdruck konnte nicht entfernt werden');
}

export async function loginWithPasskey(username: string, accountType: LoginMode): Promise<{ token?: string; role?: string }> {
  const cleanUsername = normalizeLoginIdentifier(username);
  const optionsRes = await fetch('/api/auth/webauthn/login/options', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: cleanUsername, accountType }),
  });
  const options = await optionsRes.json().catch(() => ({}));
  if (!optionsRes.ok) throw new Error(options.error || 'Fingerabdruck konnte nicht vorbereitet werden');

  const response = await startAuthentication({ optionsJSON: options });
  const verifyRes = await fetch('/api/auth/webauthn/login/verify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ response, challenge: options.challenge, username: cleanUsername, accountType }),
  });
  const result = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok || !result.success) throw new Error(result.error || 'Fingerabdruck-Login fehlgeschlagen');
  if (cleanUsername) rememberWebAuthnUsername(cleanUsername);
  return result;
}
