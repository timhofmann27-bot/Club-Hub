/**
 * Dock-Badge-Helfer — testet markPinnwandSeen / getPinnwandLastSeen:
 *  - Ohne Eintrag → 0
 *  - Nach markPinnwandSeen → Zeitstempel > 0
 *  - Kaputtes/korruptes JSON → 0 statt Crash
 *  - localStorage-Fehler (Private Mode) werfen nicht
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { markPinnwandSeen, getPinnwandLastSeen } from '../src/hooks/useDockBadges.ts';

const KEY = 'jt-pinnwand-last-seen';

function makeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

test('dockBadges: ohne Eintrag → 0', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  assert.equal(getPinnwandLastSeen(), 0);
  delete (globalThis as any).localStorage;
});

test('dockBadges: markPinnwandSeen setzt einen gültigen Zeitstempel', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  const before = Date.now();
  markPinnwandSeen();
  const seen = getPinnwandLastSeen();
  assert.ok(seen >= before, `Zeitstempel ${seen} sollte >= ${before} sein`);
  assert.ok(ls.getItem(KEY), 'Eintrag muss in localStorage liegen');
  delete (globalThis as any).localStorage;
});

test('dockBadges: korruptes JSON → 0 statt Crash', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  ls.setItem(KEY, '{kaputt');
  assert.equal(getPinnwandLastSeen(), 0);
  ls.setItem(KEY, 'kein-datum');
  assert.equal(getPinnwandLastSeen(), 0);
  delete (globalThis as any).localStorage;
});

test('dockBadges: localStorage-Fehler (Private Mode) werfen nicht', () => {
  const throwingLs = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  };
  (globalThis as any).localStorage = throwingLs;
  assert.doesNotThrow(() => markPinnwandSeen());
  assert.equal(getPinnwandLastSeen(), 0);
  delete (globalThis as any).localStorage;
});
