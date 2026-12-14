/**
 * Permissions-Policy + Kamera-Fehlertexte für den QR-Scanner (/checkin):
 *  - camera=(self) muss erlaubt sein (sonst ist der Live-Scan tot)
 *  - geolocation=(self) für TransitPlanner
 *  - Mikrofon & Co. bleiben gesperrt, jede Direktive genau einmal
 *  - getUserMedia-Fehler → richtiger Status + deutsche Meldung
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { PERMISSIONS_POLICY } from '../src/api/permissionsPolicy.ts';
import { describeCameraError } from '../src/lib/qrCamera.ts';

function directives(policy: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of policy.split(',')) {
    const [name, value] = part.trim().split('=');
    assert.ok(!map.has(name), `Direktive doppelt: ${name}`);
    map.set(name, value);
  }
  return map;
}

test('permissionsPolicy: Kamera und Standort nur für die eigene Origin', () => {
  const d = directives(PERMISSIONS_POLICY);
  assert.equal(d.get('camera'), '(self)');
  assert.equal(d.get('geolocation'), '(self)');
});

test('permissionsPolicy: Mikrofon, Payment, USB, Sensoren gesperrt', () => {
  const d = directives(PERMISSIONS_POLICY);
  for (const name of ['microphone', 'payment', 'usb', 'magnetometer', 'gyroscope', 'accelerometer', 'interest-cohort']) {
    assert.equal(d.get(name), '()', `${name} sollte gesperrt sein`);
  }
});

test('qrCamera: verweigerte Berechtigung → denied + Hinweis aufs manuelle Feld', () => {
  const r = describeCameraError({ name: 'NotAllowedError' });
  assert.equal(r.status, 'denied');
  assert.match(r.message, /Kamerazugriff verweigert/);
  assert.match(r.message, /manuell/);
});

test('qrCamera: keine Kamera → unavailable', () => {
  assert.equal(describeCameraError({ name: 'NotFoundError' }).status, 'unavailable');
  assert.equal(describeCameraError({ name: 'OverconstrainedError' }).status, 'unavailable');
});

test('qrCamera: belegte Kamera / Unbekanntes → error mit deutscher Meldung', () => {
  assert.match(describeCameraError({ name: 'NotReadableError' }).message, /andere(n)? App/);
  const unknown = describeCameraError(new Error('boom'));
  assert.equal(unknown.status, 'error');
  assert.match(unknown.message, /Kamera konnte nicht gestartet werden/);
  assert.equal(describeCameraError(null).status, 'error');
});
