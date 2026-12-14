import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatInviteesForCSV } from '../src/lib/export.ts';

test('formatInviteesForCSV: Kommentar + Antwortzeit (J3)', () => {
  const rows = formatInviteesForCSV([
    {
      name_snapshot: 'Anna',
      status: 'yes',
      guests_count: 2,
      comment: 'Komm mit dem Zug',
      responded_at: '2026-08-15T18:30:00Z',
      created_at: '2026-08-01T09:00:00Z',
      token: 'abc123',
    },
  ]);

  assert.equal(rows[0].Name, 'Anna');
  assert.equal(rows[0].Status, 'Zusage');
  assert.equal(rows[0].Gäste, 2);
  assert.equal(rows[0].Kommentar, 'Komm mit dem Zug');
  assert.match(rows[0].Antwortzeit, /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
  assert.match(rows[0].Erstellt_Am, /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
  // Token darf nicht mehr im Export landen (früher Spalte „Link“).
  assert.equal('Link' in rows[0], false);
  assert.ok(!JSON.stringify(rows[0]).includes('abc123'));
});

test('formatInviteesForCSV: alle Status-Mappings und fehlende Felder', () => {
  const rows = formatInviteesForCSV([
    { name_snapshot: 'Ben', status: 'no' },
    { name_snapshot: 'Carla', status: 'maybe' },
    { name_snapshot: 'Doro', status: null, guests_count: null },
  ]);

  assert.equal(rows[0].Status, 'Absage');
  assert.equal(rows[1].Status, 'Vielleicht');
  assert.equal(rows[2].Status, 'Offen');
  assert.equal(rows[2].Gäste, 0);
  assert.equal(rows[2].Kommentar, '-');
  assert.equal(rows[2].Antwortzeit, '-');
  assert.equal(rows[0].Kommentar, '-');
});
