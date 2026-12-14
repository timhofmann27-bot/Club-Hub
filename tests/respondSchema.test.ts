import { test } from 'node:test';
import assert from 'node:assert/strict';
import { respondSchema } from '../src/api/schemas.ts';

test('respondSchema akzeptiert alle Antwort-Status inkl. pending (B2-Undo)', () => {
  for (const status of ['yes', 'no', 'maybe', 'pending']) {
    const parsed = respondSchema.parse(status === 'no' ? { status, comment: 'Arbeit' } : { status });
    assert.equal(parsed.status, status);
  }
});

test('respondSchema akzeptiert guests_count (0–10)', () => {
  assert.equal(respondSchema.parse({ status: 'yes', guests_count: 2 }).guests_count, 2);
  assert.equal(respondSchema.parse({ status: 'yes', guests_count: 0 }).guests_count, 0);
  assert.equal(respondSchema.parse({ status: 'yes' }).guests_count, 0); // Default
  assert.equal(respondSchema.parse({ status: 'yes', guests_count: 10 }).guests_count, 10);
});

test('respondSchema lehnt unbekannte Status und zu hohe Gästezahl ab', () => {
  assert.throws(() => respondSchema.parse({ status: 'vielleicht' }));
  assert.throws(() => respondSchema.parse({ status: 'yes', guests_count: 11 }));
  assert.throws(() => respondSchema.parse({ status: 'yes', guests_count: -1 }));
  assert.throws(() => respondSchema.parse({ status: '' }));
});

test('respondSchema sanitized Kommentar (kein HTML)', () => {
  const parsed = respondSchema.parse({ status: 'yes', comment: '<script>alert(1)</script>Hallo' });
  assert.ok(!parsed.comment!.includes('<script>'));
  assert.ok(parsed.comment!.includes('Hallo'));
});

test('respondSchema: Absage nur mit Grund (min. 3 Zeichen nach Trim)', () => {
  assert.throws(() => respondSchema.parse({ status: 'no' }), /Grund/);
  assert.throws(() => respondSchema.parse({ status: 'no', comment: null }), /Grund/);
  assert.throws(() => respondSchema.parse({ status: 'no', comment: '' }), /Grund/);
  assert.throws(() => respondSchema.parse({ status: 'no', comment: '   ab   ' }), /Grund/);
  // Nur HTML ohne Text zählt nicht als Grund.
  assert.throws(() => respondSchema.parse({ status: 'no', comment: '<b></b>' }), /Grund/);
  assert.equal(respondSchema.parse({ status: 'no', comment: '  Schicht  ' }).comment, 'Schicht');
});

test('respondSchema: Zusage, Vielleicht und Zurücknehmen brauchen keinen Grund', () => {
  for (const status of ['yes', 'maybe', 'pending']) {
    assert.equal(respondSchema.parse({ status }).status, status);
  }
});
