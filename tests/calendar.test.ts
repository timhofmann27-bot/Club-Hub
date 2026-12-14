import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendarIcs, formatICalDate, type ICalEvent } from '../src/lib/ical.ts';

const event: ICalEvent = {
  id: 42,
  title: 'Stammtisch, Hauptstraße 1',
  description: 'Gemütlicher Abend\nmit Freunden',
  date: '2026-08-20T18:00:00Z',
  location: 'Hauptstraße 1; Berlin',
  meeting_point: 'Am Eingang',
  status: 'yes',
};

test('formatICalDate liefert RFC-5545 UTC', () => {
  assert.equal(formatICalDate('2026-08-20T18:00:00Z'), '20260820T180000Z');
});

test('VEVENT enthält UID, Zeiten, Summary, Description, Location', () => {
  const ics = buildCalendarIcs({ calendarName: 'Jugendtreff - Max', events: [event] });

  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('X-WR-CALNAME:Jugendtreff - Max\r\n'));
  assert.ok(ics.includes('BEGIN:VEVENT\r\n'));
  assert.ok(ics.includes('UID:event-42@club-hub.app\r\n'));
  assert.ok(ics.includes('DTSTART:20260820T180000Z\r\n'));
  assert.ok(ics.includes('DTEND:20260820T210000Z\r\n')); // 3h default
  assert.ok(ics.includes('SUMMARY:Stammtisch\\, Hauptstraße 1\r\n'));
  assert.ok(ics.includes('LOCATION:Hauptstraße 1\\; Berlin\r\n'));
  assert.ok(ics.includes('DESCRIPTION:Gemütlicher Abend\\nmit Freunden\\nTreffpunkt: Am Eingang\\nStatus: Dabei\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('C2: jedes VEVENT hat zwei VALARM-Erinnerungen (1 Tag + 2h vorher)', () => {
  const ics = buildCalendarIcs({ calendarName: 'Test', events: [event, { ...event, id: 43 }] });

  const valarmCount = (ics.match(/BEGIN:VALARM\r\n/g) || []).length;
  const actionCount = (ics.match(/ACTION:DISPLAY\r\n/g) || []).length;
  const trigger24h = (ics.match(/TRIGGER:-PT24H\r\n/g) || []).length;
  const trigger2h = (ics.match(/TRIGGER:-PT2H\r\n/g) || []).length;

  // 2 Events × 2 Alarme
  assert.equal(valarmCount, 4);
  assert.equal(actionCount, 4);
  assert.equal(trigger24h, 2);
  assert.equal(trigger2h, 2);
  assert.ok(ics.includes('DESCRIPTION:Erinnerung: Stammtisch\\, Hauptstraße 1\r\n'));
});

test('VALARM-Block liegt innerhalb des VEVENT', () => {
  const ics = buildCalendarIcs({ calendarName: 'Test', events: [event] });
  const veventStart = ics.indexOf('BEGIN:VEVENT');
  const veventEnd = ics.indexOf('END:VEVENT');
  const firstValarm = ics.indexOf('BEGIN:VALARM');
  const lastValarmEnd = ics.lastIndexOf('END:VALARM');
  assert.ok(firstValarm > veventStart && firstValarm < veventEnd);
  assert.ok(lastValarmEnd > veventStart && lastValarmEnd < veventEnd);
});

test('alarms: [] erzeugt keine VALARM-Blöcke', () => {
  const ics = buildCalendarIcs({ calendarName: 'Test', events: [event], alarms: [] });
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 0);
});

test('Per-Event-Alarms überschreiben den globalen Standard', () => {
  const ics = buildCalendarIcs({
    calendarName: 'Test',
    events: [
      { ...event, id: 1, alarms: ['-PT12H'] },
      { ...event, id: 2, alarms: [] },
      { ...event, id: 3 }, // kein Wert → globaler Standard
    ],
  });

  // Event 1: genau 1 Alarm (12h), Event 2: keine, Event 3: 2 Standard-Alarme
  assert.equal((ics.match(/TRIGGER:-PT12H\r\n/g) || []).length, 1);
  assert.equal((ics.match(/TRIGGER:-PT24H\r\n/g) || []).length, 1);
  assert.equal((ics.match(/TRIGGER:-PT2H\r\n/g) || []).length, 1);
  assert.equal((ics.match(/BEGIN:VALARM\r\n/g) || []).length, 3);
});

test('null-Alarme fallen auf den globalen Standard zurück', () => {
  const ics = buildCalendarIcs({
    calendarName: 'Test',
    events: [{ ...event, alarms: null }],
  });
  assert.equal((ics.match(/BEGIN:VALARM\r\n/g) || []).length, 2);
});

test('spezielle Dauer wird übernommen', () => {
  const ics = buildCalendarIcs({
    calendarName: 'Test',
    events: [event],
    durationMs: 2 * 60 * 60 * 1000,
  });
  assert.ok(ics.includes('DTEND:20260820T200000Z\r\n'));
});

test('enthält WebCal REFRESH-INTERVAL und X-PUBLISHED-TTL Header', () => {
  const ics = buildCalendarIcs({ calendarName: 'Test', events: [event] });
  assert.ok(ics.includes('REFRESH-INTERVAL;VALUE=DURATION:PT2H\r\n'));
  assert.ok(ics.includes('X-PUBLISHED-TTL:PT2H\r\n'));
});

test('benutzerdefinierte UID wird verwendet, wenn angegeben', () => {
  const customUidEvent: ICalEvent = {
    ...event,
    uid: 'event-42-custom-occurrence@club-hub.app',
  };
  const ics = buildCalendarIcs({ calendarName: 'Test', events: [customUidEvent] });
  assert.ok(ics.includes('UID:event-42-custom-occurrence@club-hub.app\r\n'));
});
