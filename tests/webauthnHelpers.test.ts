import test from 'node:test';
import assert from 'node:assert/strict';
import { getWebAuthnContext, getPlatformAuthenticatorSelection } from '../src/lib/webauthnServer.ts';

test('getWebAuthnContext uses forwarded host and https origin in production', () => {
  const ctx = getWebAuthnContext({
    protocol: 'http',
    get: (name: string) => name.toLowerCase() === 'host' ? '127.0.0.1:3000' : undefined,
    headers: {
      'x-forwarded-host': 'club.example.invalid',
      'x-forwarded-proto': 'https',
    },
  });

  assert.deepEqual(ctx, {
    rpName: 'Club-Hub',
    rpID: 'club.example.invalid',
    origin: 'https://club.example.invalid',
  });
});

test('registration requires the built-in platform authenticator so phones use fingerprint instead of external keys', () => {
  // residentKey is 'discouraged' (non-discoverable) to avoid the
  // "unknown error occurred while talking to the credential manager"
  // failure mode that Samsung Pass / Google Password Manager trigger
  // when also asked to keep a discoverable copy of the credential.
  assert.deepEqual(getPlatformAuthenticatorSelection(), {
    authenticatorAttachment: 'platform',
    residentKey: 'discouraged',
    requireResidentKey: false,
    userVerification: 'required',
  });
});
