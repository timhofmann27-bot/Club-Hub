import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSwipe, shouldCommit } from '../src/lib/swipeNav.ts';

const tabs = (value: string) => ({ ids: ['a', 'b', 'c'], value, onChange: () => {} });

test('Reiter zuerst: weiter/zurück innerhalb der Reiter', () => {
  assert.deepEqual(resolveSwipe(1, tabs('a'), '/events/3'), { type: 'tab', id: 'b' });
  assert.deepEqual(resolveSwipe(-1, tabs('c'), '/events/3'), { type: 'tab', id: 'b' });
});

test('Am Reiter-Ende: auf Dock-Seiten zum nächsten Bereich, sonst nichts', () => {
  assert.deepEqual(resolveSwipe(1, tabs('c'), '/pinnwand'), null, 'Pinnwand ist der letzte Dock-Bereich');
  assert.deepEqual(resolveSwipe(-1, tabs('a'), '/pinnwand'), { type: 'route', path: '/kalender' });
  assert.equal(resolveSwipe(1, tabs('c'), '/events/3'), null);
});

test('Ohne Reiter: Dock-Bereiche Aktionen ↔ Kalender ↔ Pinnwand', () => {
  assert.deepEqual(resolveSwipe(1, null, '/'), { type: 'route', path: '/kalender' });
  assert.deepEqual(resolveSwipe(1, null, '/kalender'), { type: 'route', path: '/pinnwand' });
  assert.deepEqual(resolveSwipe(-1, null, '/kalender'), { type: 'route', path: '/' });
  assert.deepEqual(resolveSwipe(-1, null, '/'), { type: 'sidebar' }, 'nichts davor → Seitenmenü');
  assert.equal(resolveSwipe(1, null, '/persons'), null, 'Nicht-Dock-Seiten ohne Reiter: kein Wechsel');
});

test('Ein einzelner Reiter zählt nicht als Reiterleiste', () => {
  assert.deepEqual(resolveSwipe(1, { ids: ['x'], value: 'x', onChange: () => {} }, '/'), { type: 'route', path: '/kalender' });
});

test('Einrasten: weit genug oder schneller Schnipser', () => {
  assert.equal(shouldCommit(-120, 400, 390), true, '> 28 % der Breite');
  assert.equal(shouldCommit(-60, 80, 390), true, 'schneller Schnipser');
  assert.equal(shouldCommit(-60, 400, 390), false, 'zu kurz und zu langsam');
  assert.equal(shouldCommit(30, 20, 390), false, 'unter Mindestweg');
});

test('Nach rechts ohne Ziel davor öffnet das Seitenmenü', () => {
  assert.deepEqual(resolveSwipe(-1, null, '/persons'), { type: 'sidebar' });
  assert.deepEqual(resolveSwipe(-1, tabs('a'), '/events/3'), { type: 'sidebar' }, 'erster Reiter');
  assert.equal(resolveSwipe(-1, null, '/', undefined, false), null, 'ohne Seitenmenü: nichts');
  assert.equal(resolveSwipe(1, null, '/persons'), null, 'nach links nie Seitenmenü');
});
