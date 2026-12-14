/**
 * Regressionstests fuer den Routen-Link an Events (Komoot & Co).
 *
 * Hintergrund: Das Dashboard-Formular hatte das Feld "Route Link" von Anfang
 * an, aber `eventSchema` kannte `route_link` nicht. Zod entfernt unbekannte
 * Keys stillschweigend, also kam der Wert nie in INSERT/UPDATE an und blieb in
 * der DB NULL. Der Route-Tab in EventDetails haengt an `aktion.route_link` und
 * war deshalb nie sichtbar — das Feature sah "nicht deployed" aus, obwohl der
 * Frontend-Code live war.
 *
 * Zusaetzlich: Der Link wird als href UND als iframe-src gerendert. `new URL()`
 * akzeptiert auch `javascript:`, deshalb muss das Schema auf http/https
 * begrenzen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventSchema } from '../src/api/schemas.ts';
import {
  buildKomootEmbedUrl,
  isSafeRouteLink,
  normalizeRouteLink,
  parseKomootTourId,
} from '../src/lib/routeLink.ts';

const baseEvent = {
  title: 'Wanderung Schwarzachtal',
  date: '2027-05-01T09:00:00.000Z',
  location: 'Schwarzachtal',
  type: 'wanderung' as const,
};

test('eventSchema behaelt route_link statt ihn stillschweigend zu verwerfen', () => {
  // Arrange
  const input = { ...baseEvent, route_link: 'https://www.komoot.de/tour/1234567897' };

  // Act
  const parsed = eventSchema.parse(input);

  // Assert
  assert.equal(parsed.route_link, 'https://www.komoot.de/tour/1234567897');
});

test('eventSchema akzeptiert Events ohne route_link', () => {
  const parsed = eventSchema.parse(baseEvent);
  assert.equal(parsed.route_link, null);
});

test('eventSchema normalisiert leeren route_link zu null', () => {
  for (const empty of ['', '   ', null, undefined]) {
    const parsed = eventSchema.parse({ ...baseEvent, route_link: empty });
    assert.equal(parsed.route_link, null, `Eingabe ${JSON.stringify(empty)}`);
  }
});

test('eventSchema trimmt umgebende Leerzeichen im route_link', () => {
  const parsed = eventSchema.parse({
    ...baseEvent,
    route_link: '  https://www.outdooractive.com/de/route/42  ',
  });
  assert.equal(parsed.route_link, 'https://www.outdooractive.com/de/route/42');
});

test('eventSchema lehnt javascript:-URLs ab (XSS ueber href/iframe-src)', () => {
  assert.throws(
    () => eventSchema.parse({ ...baseEvent, route_link: 'javascript:alert(1)' }),
    /Routen-Link muss mit http/,
  );
});

test('eventSchema lehnt data:-URLs ab', () => {
  assert.throws(
    () => eventSchema.parse({ ...baseEvent, route_link: 'data:text/html,<script>alert(1)</script>' }),
    /Routen-Link muss mit http/,
  );
});

test('eventSchema lehnt Freitext ab, der keine URL ist', () => {
  assert.throws(
    () => eventSchema.parse({ ...baseEvent, route_link: 'komoot.de/tour/123' }),
    /Routen-Link muss mit http/,
  );
});

test('isSafeRouteLink erlaubt nur http und https', () => {
  assert.equal(isSafeRouteLink('https://www.komoot.de/tour/1'), true);
  assert.equal(isSafeRouteLink('http://www.komoot.de/tour/1'), true);
  assert.equal(isSafeRouteLink('javascript:alert(1)'), false);
  assert.equal(isSafeRouteLink('data:text/html,x'), false);
  assert.equal(isSafeRouteLink('file:///etc/passwd'), false);
  assert.equal(isSafeRouteLink('nicht-mal-eine-url'), false);
});

test('normalizeRouteLink macht aus Leerwerten genau null', () => {
  assert.equal(normalizeRouteLink('  '), null);
  assert.equal(normalizeRouteLink(''), null);
  assert.equal(normalizeRouteLink(null), null);
  assert.equal(normalizeRouteLink(undefined), null);
  assert.equal(normalizeRouteLink(' https://a.de '), 'https://a.de');
});

/**
 * Der eigentliche Live-Bug war nicht das Schema, sondern die SQL-Statements:
 * Sie listeten route_link nicht auf, also blieb die Spalte NULL und der
 * Route-Tab erschien nie. Das laesst sich ohne native DB-Bindings nur an der
 * Quelle pruefen — genau diese Regression rechtfertigt den Source-Check.
 */
test('Admin-Routen schreiben route_link in INSERT und UPDATE', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/api/routes/admin.ts', import.meta.url), 'utf8');

  const insert = source.match(/INSERT INTO events \([^)]*\)/);
  assert.ok(insert, 'INSERT INTO events nicht gefunden');
  assert.match(insert[0], /route_link/, 'INSERT INTO events speichert route_link nicht');

  const update = source.match(/UPDATE events SET title[^']*/);
  assert.ok(update, 'UPDATE events SET title ... nicht gefunden');
  assert.match(update[0], /route_link/, 'UPDATE events speichert route_link nicht');
});

/**
 * Regressionstests fuer die Komoot-Einbettung.
 *
 * Hintergrund: Der fruehere Regex verlangte `tour/<id>` direkt hinter der
 * Domain. Komoot leitet inzwischen auf Sprachpfade um
 * (komoot.de/tour/123 -> 301 -> komoot.com/de-de/tour/123). Genau diese
 * Adresse kopieren Nutzer aus der Adresszeile — der Abgleich schlug fehl, es
 * wurde nie ein iframe gebaut und die Ansicht zeigte sofort die Ersatzkachel.
 */
test('parseKomootTourId erkennt Touren mit Sprachpfad', () => {
  // Arrange
  const withLanguagePath = 'https://www.komoot.com/de-de/tour/1234567897';

  // Act
  const tourId = parseKomootTourId(withLanguagePath);

  // Assert
  assert.equal(tourId, '1234567897');
});

test('parseKomootTourId erkennt alle gaengigen Komoot-Tour-Formen', () => {
  // Arrange
  const variants = [
    'https://www.komoot.de/tour/1234567897',
    'https://www.komoot.com/tour/1234567897',
    'https://www.komoot.com/de-de/tour/1234567897',
    'https://www.komoot.de/user/1234/tour/1234567897',
    'https://www.komoot.com/de-de/user/1234/tour/1234567897',
    'https://www.komoot.de/smarttour/1234567897',
    'https://www.komoot.com/en-us/smarttour/1234567897',
    'https://www.komoot.de/tour/1234567897?ref=wtd',
    'https://www.komoot.de/tour/1234567897/',
  ];

  // Act & Assert
  for (const url of variants) {
    assert.equal(parseKomootTourId(url), '1234567897', `nicht erkannt: ${url}`);
  }
});

test('parseKomootTourId lehnt Sammlungen und fremde Hosts ab', () => {
  // Arrange
  const rejected = [
    'https://www.komoot.de/collection/1234567',        // hat keine Embed-Ansicht
    'https://www.komoot.de/tour/abc',                  // keine numerische ID
    'https://www.komoot.de/tour',                      // ID fehlt
    'https://www.strava.com/tour/1234567897',          // anderer Anbieter
    'https://evil.example.com/komoot.de/tour/123',     // Host nur im Pfad
    'javascript:alert(1)//komoot.de/tour/1',           // kein http/https
  ];

  // Act & Assert
  for (const url of rejected) {
    assert.equal(parseKomootTourId(url), null, `faelschlich erkannt: ${url}`);
  }
});

test('buildKomootEmbedUrl zeigt auf komoot.com, um den 301 von komoot.de zu vermeiden', () => {
  // Arrange
  const tourId = '1234567897';

  // Act
  const embedUrl = buildKomootEmbedUrl(tourId);

  // Assert
  assert.equal(embedUrl, 'https://www.komoot.com/tour/1234567897/embed');
});
