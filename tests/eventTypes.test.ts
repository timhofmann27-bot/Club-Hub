import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  EVENT_TYPE_PRESETS, createCustomType, defaultEventTypeConfig, mergeEventTypes, parseEventTypeConfig,
  presetTypes, resolveEventType, selectableEventTypes,
} from '../src/lib/eventTypes.ts';
import { readEventTypes, saveEventTypes } from '../src/services/eventTypeService.ts';
import { eventSchema, eventTypesSchema } from '../src/api/schemas.ts';
import { visibleBoardCategories } from '../src/lib/boardUtils.tsx';

const labels = (types: { label: string }[]) => types.map((t) => t.label);

test('jede Vorlage liefert eindeutige, speicherbare Arten inkl. „Termin“', () => {
  for (const preset of EVENT_TYPE_PRESETS) {
    const types = presetTypes(preset.id);
    assert.equal(new Set(types.map((t) => t.key)).size, types.length, preset.id);
    assert.ok(types.some((t) => t.key === 'event'), preset.id);
    assert.ok(eventTypesSchema.safeParse({ types }).success, preset.id);
    assert.ok(!types.some((t) => t.key === 'demo'), preset.id);
  }
  assert.deepEqual(labels(presetTypes('fussball')).slice(0, 2), ['Training', 'Spiel']);
});

test('ohne oder mit kaputten Daten gilt der neutrale Standard als „nicht eingerichtet“', () => {
  for (const raw of [null, 'kaputt{', '{}', '[]', '[{"key":"<b>","label":"x","tone":"accent"}]']) {
    assert.deepEqual(parseEventTypeConfig(raw), defaultEventTypeConfig());
  }
});

test('speichern und lesen; „Termin“ lässt sich nicht abwählen', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT)');
  assert.equal(readEventTypes(db).configured, false);
  saveEventTypes(db, presetTypes('fussball').map((t) => ({ ...t, active: t.key === 'spiel' })));
  const config = readEventTypes(db);
  assert.equal(config.configured, true);
  assert.deepEqual(labels(selectableEventTypes(config.types)), ['Spiel', 'Termin']);
  db.close();
});

test('alte und abgewählte Arten behalten ihren Namen', () => {
  const types = presetTypes('fussball').map((t) => (t.key === 'spiel' ? { ...t, active: false } : t));
  assert.equal(resolveEventType(types, 'spiel').label, 'Spiel');
  assert.equal(resolveEventType(types, 'wanderung').label, 'Wanderung');
  assert.equal(resolveEventType(types, 'gibt-es-nicht').label, 'Termin');
  assert.equal(resolveEventType(types, 'constructor').label, 'Termin');
  assert.ok(selectableEventTypes(types, 'wanderung').some((t) => t.key === 'wanderung'));
  assert.ok(!selectableEventTypes(types).some((t) => t.key === 'spiel'));
});

test('Vorlage dazuladen behält eigene Arten und aktiviert abgewählte wieder', () => {
  const start = presetTypes('fussball').map((t) => ({ ...t, active: t.key !== 'feier' }));
  const own = createCustomType('  Elternabend ', start);
  const merged = mergeEventTypes([...start, own], presetTypes('musik'));
  assert.equal(own.label, 'Elternabend');
  assert.ok(labels(merged).includes('Elternabend') && labels(merged).includes('Probe'));
  assert.equal(merged.find((t) => t.key === 'feier')?.active, true);
  assert.equal(new Set(merged.map((t) => t.key)).size, merged.length);
});

test('Termin-Schema nimmt neue Arten an und lehnt Unfug ab', () => {
  const base = { title: 'A', date: '2027-01-01T10:00', location: 'B' };
  assert.equal(eventSchema.parse(base).type, 'event');
  assert.equal(eventSchema.parse({ ...base, type: 'training' }).type, 'training');
  assert.equal(eventSchema.safeParse({ ...base, type: '<script>' }).success, false);
  assert.equal(eventTypesSchema.safeParse({ types: [{ key: 'x', label: '<b></b>', tone: 'accent', active: true }] }).success, false);
});

test('„&“ im Namen bleibt lesbar', () => {
  const parsed = eventTypesSchema.parse({ types: [{ key: 'x', label: 'Rock & Pop', tone: 'accent', active: true }] });
  assert.equal(parsed.types[0].label, 'Rock & Pop');
});

test('Pinnwand zeigt „Demo“ nur bei passender Terminart', () => {
  assert.ok(!visibleBoardCategories(presetTypes('fussball')).some((c) => c.key === 'demo'));
  assert.ok(visibleBoardCategories([resolveEventType([], 'demo')].map((t) => ({ ...t, active: true }))).some((c) => c.key === 'demo'));
});
