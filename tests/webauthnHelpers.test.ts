import test from 'node:test';
import assert from 'node:assert/strict';
import { getWebAuthnContext, encodeUserHandle, decodeUserHandle, getPlatformAuthenticatorSelection } from '../src/lib/webauthnServer.ts';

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
    rpName: 'Vereinsrunde',
    rpID: 'club.example.invalid',
    origin: 'https://club.example.invalid',
  });
});

test('encodeUserHandle and decodeUserHandle round-trip admin and person identities', () => {
  assert.deepEqual(decodeUserHandle(encodeUserHandle('admin', 7)), { userType: 'admin', userId: 7 });
  assert.deepEqual(decodeUserHandle(encodeUserHandle('person', 42)), { userType: 'person', userId: 42 });
});

test('decodeUserHandle rejects malformed handles', () => {
  assert.equal(decodeUserHandle('not-base64url'), null);
  assert.equal(decodeUserHandle(Buffer.from('bad:1').toString('base64url')), null);
  assert.equal(decodeUserHandle(Buffer.from('admin:nope').toString('base64url')), null);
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
