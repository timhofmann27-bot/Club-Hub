/**
 * Offline-Dashboard-Cache — testet saveDashboardCache / loadDashboardCache /
 * clearDashboardCache mit einem localStorage-Stub:
 *  - Roundtrip speichern → laden
 *  - Leerer Cache → null
 *  - Korruptes JSON / falsche Struktur → null (kein Crash)
 *  - clear entfernt den Cache
 *  - localStorage-Fehler (Private Mode) werfen nicht
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  saveDashboardCache,
  loadDashboardCache,
  clearDashboardCache,
} from '../src/lib/offlineDashboard.ts';

function makeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    _store: store,
  };
}

test('offlineDashboard: Roundtrip speichert und lädt denselben Stand', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;

  const data = {
    savedAt: '2026-08-14T07:30:00.000Z',
    user: { id: 1, name: 'Anna', xp: 42 } as any,
    invitations: [{ token: 't1', title: 'Nachtwanderung', date: '2026-08-15T18:00:00' } as any],
    datePolls: [{ id: 1, title: 'Termin' } as any],
    penalties: [],
  };
  saveDashboardCache(data as any);
  assert.deepEqual(loadDashboardCache(), data);
  delete (globalThis as any).localStorage;
});

test('offlineDashboard: kein Cache → null', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  assert.equal(loadDashboardCache(), null);
  delete (globalThis as any).localStorage;
});

test('offlineDashboard: korruptes JSON → null statt Crash', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  ls.setItem('club-hub-dashboard-cache-v2', '{kaputt');
  assert.equal(loadDashboardCache(), null);
  delete (globalThis as any).localStorage;
});

test('offlineDashboard: falsche Struktur (keine invitations) → null', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  ls.setItem('club-hub-dashboard-cache-v2', JSON.stringify({ savedAt: 'x', user: null }));
  assert.equal(loadDashboardCache(), null);
  delete (globalThis as any).localStorage;
});

test('offlineDashboard: clear entfernt den Cache', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  saveDashboardCache({ savedAt: 'x', user: null, invitations: [], datePolls: [], penalties: [] } as any);
  assert.notEqual(loadDashboardCache(), null);
  clearDashboardCache();
  assert.equal(loadDashboardCache(), null);
  delete (globalThis as any).localStorage;
});

test('offlineDashboard: localStorage-Fehler (Private Mode) werfen nicht', () => {
  const throwingLs = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  };
  (globalThis as any).localStorage = throwingLs;

  assert.doesNotThrow(() => {
    saveDashboardCache({ savedAt: 'x', user: null, invitations: [], datePolls: [], penalties: [] } as any);
  });
  assert.equal(loadDashboardCache(), null);
  assert.doesNotThrow(() => clearDashboardCache());
  delete (globalThis as any).localStorage;
});
