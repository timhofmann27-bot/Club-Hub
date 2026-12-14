/**
 * Wiederkehrende Events (Perfektions-Plan C4):
 *  - expandRecurringDates: täglich/wöchentlich/monatlich/jährlich,
 *    Monats-Ende-Clamping (31. → 28./29. Feb), Serie-bis-Grenze,
 *    Zeitraum-Filter, Uhrzeit bleibt erhalten
 *  - eventSchema: recurrence_pattern/recurrence_until werden validiert
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { format } from 'date-fns';
import {
  expandRecurringDates,
  isRecurrencePattern,
  RECURRENCE_LABELS,
  RECURRENCE_PATTERNS,
  type RecurrencePattern,
} from '../src/lib/recurrence.ts';
import { eventSchema } from '../src/api/schemas.ts';

const fmt = (d: Date) => format(d, 'yyyy-MM-dd');
const range = (from: string, to: string) => ({
  rangeStart: new Date(`${from}T00:00:00`),
  rangeEnd: new Date(`${to}T23:59:59`),
});

const run = (baseDate: string, pattern: RecurrencePattern | null, opts: { until?: string; from: string; to: string }) =>
  expandRecurringDates({
    baseDate,
    pattern,
    until: opts.until ?? null,
    ...range(opts.from, opts.to),
  }).map(fmt);

test('täglich: erzeugt jede Instanz im Zeitraum', () => {
  assert.deepEqual(run('2026-08-15T14:00:00', 'daily', { from: '2026-08-14', to: '2026-08-18' }), [
    '2026-08-15', '2026-08-16', '2026-08-17', '2026-08-18',
  ]);
});

test('wöchentlich: immer der gleiche Wochentag', () => {
  assert.deepEqual(run('2026-08-15T14:00:00', 'weekly', { from: '2026-08-01', to: '2026-08-31' }), [
    '2026-08-15', '2026-08-22', '2026-08-29',
  ]);
});

test('monatlich: 31. wird am Monatsende geklemmt (Jan → Feb → Mrz)', () => {
  assert.deepEqual(run('2026-01-31T10:00:00', 'monthly', { from: '2026-01-01', to: '2026-06-30' }), [
    '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30',
  ]);
});

test('jährlich: 29. Feb fällt in Normaljahren auf den 28. Feb', () => {
  assert.deepEqual(run('2024-02-29T09:00:00', 'yearly', { from: '2024-01-01', to: '2027-12-31' }), [
    '2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28',
  ]);
});

test('Serie-bis: Instanz am Enddatum zählt, danach nicht mehr', () => {
  const dates = run('2026-08-15T14:00:00', 'weekly', {
    from: '2026-08-01', to: '2026-10-31', until: '2026-09-05',
  });
  assert.deepEqual(dates, ['2026-08-15', '2026-08-22', '2026-08-29', '2026-09-05']);
});

test('ohne Muster: nur der Basistermin — und nur wenn im Zeitraum', () => {
  assert.deepEqual(run('2026-08-15T14:00:00', null, { from: '2026-08-14', to: '2026-08-18' }), ['2026-08-15']);
  assert.deepEqual(run('2026-08-15T14:00:00', null, { from: '2026-09-01', to: '2026-09-30' }), []);
});

test('Uhrzeit des Basistermins bleibt bei jeder Instanz erhalten', () => {
  const instances = expandRecurringDates({
    baseDate: '2026-08-15T18:30:00',
    pattern: 'weekly',
    ...range('2026-08-01', '2026-08-31'),
  });
  assert.equal(instances.length, 3);
  for (const inst of instances) assert.equal(format(inst, 'HH:mm'), '18:30');
});

test('kaputtes Basisdatum liefert keine Instanzen', () => {
  assert.deepEqual(run('kein-datum', 'weekly', { from: '2026-01-01', to: '2026-12-31' }), []);
});

test('Zeitraumgrenzen sind inklusiv', () => {
  const instances = expandRecurringDates({
    baseDate: '2026-08-15T10:00:00',
    pattern: 'weekly',
    ...range('2026-08-15', '2026-08-22'),
  });
  assert.deepEqual(instances.map(fmt), ['2026-08-15', '2026-08-22']);
});

test('Pattern-Helfer und Labels', () => {
  assert.equal(isRecurrencePattern('weekly'), true);
  assert.equal(isRecurrencePattern('fortnightly'), false);
  assert.equal(isRecurrencePattern(null), false);
  assert.deepEqual(RECURRENCE_PATTERNS, ['daily', 'weekly', 'monthly', 'yearly']);
  assert.equal(RECURRENCE_LABELS.weekly, 'Wöchentlich');
});

test('eventSchema akzeptiert Serien-Felder', () => {
  const parsed = eventSchema.parse({
    title: 'Stammtisch',
    date: '2026-08-15T19:00:00',
    location: 'Biergarten',
    type: 'event',
    recurrence_pattern: 'weekly',
    recurrence_until: '2026-12-31',
  });
  assert.equal(parsed.recurrence_pattern, 'weekly');
  assert.equal(parsed.recurrence_until, '2026-12-31');
});

test('eventSchema akzeptiert einmalige Events ohne Serien-Felder', () => {
  const parsed = eventSchema.parse({
    title: 'Einmalig',
    date: '2026-08-15T19:00:00',
    location: 'Park',
    type: 'event',
  });
  assert.equal(parsed.recurrence_pattern, undefined);
});

test('eventSchema lehnt unbekannte Serien-Muster ab', () => {
  assert.throws(() =>
    eventSchema.parse({
      title: 'X',
      date: '2026-08-15T19:00:00',
      location: 'Y',
      type: 'event',
      recurrence_pattern: 'fortnightly',
    })
  );
});

test('Ausnahmen blendet einzelne Instanzen aus Serie aus', () => {
  const dates = expandRecurringDates({
    baseDate: '2026-08-15T14:00:00',
    pattern: 'weekly',
    exceptions: ['2026-08-22'],
    ...range('2026-08-01', '2026-08-31'),
  }).map(fmt);
  assert.deepEqual(dates, ['2026-08-15', '2026-08-29']);
});

test('Ausnahmen filtern einmaligen Termin wenn Datum matcht', () => {
  const dates = expandRecurringDates({
    baseDate: '2026-08-15T14:00:00',
    pattern: null,
    exceptions: ['2026-08-15'],
    ...range('2026-08-01', '2026-08-31'),
  });
  assert.deepEqual(dates, []);
});

test('Mehrere Ausnahmen entfernen mehrere Termine', () => {
  const dates = expandRecurringDates({
    baseDate: '2026-08-15T14:00:00',
    pattern: 'daily',
    exceptions: ['2026-08-16', '2026-08-18'],
    ...range('2026-08-15', '2026-08-20'),
  }).map(fmt);
  assert.deepEqual(dates, ['2026-08-15', '2026-08-17', '2026-08-19', '2026-08-20']);
});

test('Leere Ausnahmen-Liste verhält sich wie undefiniert', () => {
  const withEmpty = expandRecurringDates({
    baseDate: '2026-08-15T14:00:00',
    pattern: 'weekly',
    exceptions: [],
    ...range('2026-08-01', '2026-08-31'),
  }).map(fmt);
  const without = run('2026-08-15T14:00:00', 'weekly', { from: '2026-08-01', to: '2026-08-31' });
  assert.deepEqual(withEmpty, without);
});
