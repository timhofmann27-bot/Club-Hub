/**
 * Check-in-QR-Payload (Admin-Scanner /checkin) — parseCheckinPayload:
 *  - Event-URL mit Token → eventId + Token
 *  - URL-codierte Tokens (base64url des Event-QR, encodeURIComponent)
 *  - Präfix-Pfade (/app/checkin/12)
 *  - Fehler: Nicht-URL, fehlendes Token, fehlende/ungültige eventId
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCheckinPayload } from '../src/lib/checkinQr.ts';

test('checkinQr: Event-URL → eventId + Token', () => {
  const payload = parseCheckinPayload('https://orga.example.de/checkin/42?token=abc123');
  assert.deepEqual(payload, { eventId: 42, token: 'abc123' });
});

test('checkinQr: Team aus dem Code', () => {
  const payload = parseCheckinPayload('https://orga.example.de/checkin/42?token=abc123&team=a1b2');
  assert.deepEqual(payload, { eventId: 42, token: 'abc123', team: 'a1b2' });
});

test('checkinQr: Leerzeichen am Rand werden ignoriert', () => {
  const payload = parseCheckinPayload('  https://orga.example.de/checkin/7?token=t  \n');
  assert.deepEqual(payload, { eventId: 7, token: 't' });
});

test('checkinQr: URL-codiertes Token wird dekodiert', () => {
  const token = 'eyJldmVudElkIjo0Mn0=+/';
  const payload = parseCheckinPayload(
    `http://localhost:8080/checkin/42?token=${encodeURIComponent(token)}`
  );
  assert.equal(payload.token, token);
});

test('checkinQr: Präfix-Pfad vor /checkin wird toleriert', () => {
  const payload = parseCheckinPayload('https://orga.example.de/app/checkin/12?token=x');
  assert.equal(payload.eventId, 12);
});

test('checkinQr: Nicht-URL → Formatfehler', () => {
  assert.throws(
    () => parseCheckinPayload('42:abc'),
    /Ungültiges QR-Code Format/
  );
});

test('checkinQr: fehlendes Token → Fehler', () => {
  assert.throws(
    () => parseCheckinPayload('https://orga.example.de/checkin/42'),
    /Event-ID oder Token/
  );
});

test('checkinQr: fehlende eventId → Fehler', () => {
  assert.throws(
    () => parseCheckinPayload('https://orga.example.de/checkin/?token=abc'),
    /Event-ID oder Token/
  );
  assert.throws(
    () => parseCheckinPayload('https://orga.example.de/profile/3?token=abc'),
    /Event-ID oder Token/
  );
});

test('checkinQr: nicht-numerische eventId wird abgelehnt (kein Pfad-Einschleusen)', () => {
  assert.throws(
    () => parseCheckinPayload('https://orga.example.de/checkin/..%2Fadmin?token=abc'),
    /Ungültige Event-ID/
  );
  assert.throws(
    () => parseCheckinPayload('https://orga.example.de/checkin/12abc?token=abc'),
    /Ungültige Event-ID/
  );
});
