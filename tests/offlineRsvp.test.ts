/**
 * Offline-RSVP-Queue — testet getPendingRsvps / enqueueRsvp / removeRsvp /
 * respondRsvp / flushPendingRsvps mit localStorage- und fetch-Stub:
 *  - Roundtrip einreihen → lesen
 *  - Letzter Wunsch pro Token gewinnt (Überschreiben statt Duplikat)
 *  - remove entfernt gezielt
 *  - localStorage-Fehler (Private Mode) werfen nicht
 *  - respondRsvp: offline → queued; Netzfehler → queued; HTTP-Fehler → error
 *  - flush: ok → entfernt; 404/400 → entfernt; 401 → bleibt
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enqueueRsvp,
  getPendingRsvps,
  removeRsvp,
  respondRsvp,
  flushPendingRsvps,
} from '../src/lib/offlineRsvp.ts';

function makeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

function setOnline(onLine: boolean) {
  (globalThis as any).navigator = { onLine };
}

function setFetch(impl: (url: string, init?: any) => Promise<any>) {
  (globalThis as any).fetch = impl;
}

test('offlineRsvp: Roundtrip einreihen → lesen', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueRsvp({ token: 'tok1', status: 'yes', queuedAt: '2026-08-15T10:00:00Z' });
  const queue = getPendingRsvps();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].token, 'tok1');
  assert.equal(queue[0].status, 'yes');
  delete (globalThis as any).localStorage;
});

test('offlineRsvp: Letzter Wunsch pro Token gewinnt (Überschreiben)', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueRsvp({ token: 'tok1', status: 'yes', queuedAt: 'a' });
  enqueueRsvp({ token: 'tok1', status: 'no', queuedAt: 'b' });
  enqueueRsvp({ token: 'tok2', status: 'maybe', queuedAt: 'c' });
  const queue = getPendingRsvps();
  assert.equal(queue.length, 2);
  const tok1 = queue.find((q) => q.token === 'tok1');
  assert.equal(tok1?.status, 'no');
  delete (globalThis as any).localStorage;
});

test('offlineRsvp: remove entfernt nur den passenden Eintrag', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueRsvp({ token: 'tok1', status: 'yes', queuedAt: 'a' });
  enqueueRsvp({ token: 'tok2', status: 'no', queuedAt: 'b' });
  removeRsvp('tok1');
  const queue = getPendingRsvps();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].token, 'tok2');
  delete (globalThis as any).localStorage;
});

test('offlineRsvp: leere/korrupte Queue → [] statt Crash', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  assert.deepEqual(getPendingRsvps(), []);
  ls.setItem('club-hub-rsvp-queue-v1', '{kaputt');
  assert.deepEqual(getPendingRsvps(), []);
  ls.setItem('club-hub-rsvp-queue-v1', JSON.stringify({ not: 'an array' }));
  assert.deepEqual(getPendingRsvps(), []);
  delete (globalThis as any).localStorage;
});

test('offlineRsvp: localStorage-Fehler (Private Mode) werfen nicht', () => {
  const throwingLs = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  };
  (globalThis as any).localStorage = throwingLs;
  assert.doesNotThrow(() => enqueueRsvp({ token: 'tok1', status: 'yes', queuedAt: 'a' }));
  assert.deepEqual(getPendingRsvps(), []);
  assert.doesNotThrow(() => removeRsvp('tok1'));
  delete (globalThis as any).localStorage;
});

test('offlineRsvp: respondRsvp offline → queued, kein fetch', async () => {
  (globalThis as any).localStorage = makeLocalStorage();
  setOnline(false);
  let fetched = false;
  setFetch(async () => { fetched = true; return { ok: true }; });
  const result = await respondRsvp('tok1', { status: 'yes' });
  assert.equal(result.ok, false);
  assert.equal((result as any).queued, true);
  assert.equal(fetched, false);
  assert.equal(getPendingRsvps().length, 1);
  delete (globalThis as any).localStorage;
  delete (globalThis as any).fetch;
  delete (globalThis as any).navigator;
});

test('offlineRsvp: respondRsvp Netzfehler → queued', async () => {
  (globalThis as any).localStorage = makeLocalStorage();
  setOnline(true);
  setFetch(async () => { throw new TypeError('Failed to fetch'); });
  const result = await respondRsvp('tok1', { status: 'yes' });
  assert.equal((result as any).queued, true);
  assert.equal(getPendingRsvps().length, 1);
  delete (globalThis as any).localStorage;
  delete (globalThis as any).fetch;
  delete (globalThis as any).navigator;
});

test('offlineRsvp: respondRsvp HTTP-Fehler → error, NICHT gequeued', async () => {
  (globalThis as any).localStorage = makeLocalStorage();
  setOnline(true);
  setFetch(async () => ({ ok: false, status: 400, json: async () => ({ error: 'Frist abgelaufen' }) }));
  const result = await respondRsvp('tok1', { status: 'yes' });
  assert.equal(result.ok, false);
  assert.equal((result as any).queued, undefined);
  assert.equal((result as any).error, 'Frist abgelaufen');
  assert.equal(getPendingRsvps().length, 0);
  delete (globalThis as any).localStorage;
  delete (globalThis as any).fetch;
  delete (globalThis as any).navigator;
});

test('offlineRsvp: respondRsvp online Erfolg → ok, nicht gequeued', async () => {
  (globalThis as any).localStorage = makeLocalStorage();
  setOnline(true);
  setFetch(async () => ({ ok: true, status: 200, json: async () => ({ success: true }) }));
  const result = await respondRsvp('tok1', { status: 'yes' });
  assert.equal(result.ok, true);
  assert.equal(getPendingRsvps().length, 0);
  delete (globalThis as any).localStorage;
  delete (globalThis as any).fetch;
  delete (globalThis as any).navigator;
});

test('offlineRsvp: gleicher Token in zwei Teams bleibt getrennt, flush sendet das richtige X-Team', async () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueRsvp({ token: 'same', status: 'yes', queuedAt: 'a', team: '1' });
  enqueueRsvp({ token: 'same', status: 'no', queuedAt: 'b', team: '2' });
  assert.deepEqual(getPendingRsvps().map((q) => [q.token, q.team, q.status]), [
    ['same', '1', 'yes'],
    ['same', '2', 'no'],
  ]);

  const calls: Array<{ team: string; status: string }> = [];
  setFetch(async (_url: string, init?: any) => {
    calls.push({ team: init.headers['X-Team'], status: JSON.parse(init.body).status });
    return { ok: true, status: 200 };
  });
  assert.equal(await flushPendingRsvps(), 2);
  assert.deepEqual(calls, [{ team: '1', status: 'yes' }, { team: '2', status: 'no' }]);
  assert.equal(getPendingRsvps().length, 0);
  delete (globalThis as any).localStorage;
  delete (globalThis as any).fetch;
  delete (globalThis as any).navigator;
});

test('offlineRsvp: flush — ok entfernt, 404 entfernt, 401 bleibt', async () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueRsvp({ token: 'ok', status: 'yes', queuedAt: 'a' });
  enqueueRsvp({ token: 'weg404', status: 'no', queuedAt: 'b' });
  enqueueRsvp({ token: 'bleibt401', status: 'maybe', queuedAt: 'c' });
  setFetch(async (url: string) => {
    if (url.includes('ok')) return { ok: true, status: 200 };
    if (url.includes('weg404')) return { ok: false, status: 404 };
    return { ok: false, status: 401 };
  });
  const synced = await flushPendingRsvps();
  assert.equal(synced, 1);
  const remaining = getPendingRsvps().map((q) => q.token);
  assert.deepEqual(remaining, ['bleibt401']);
  delete (globalThis as any).localStorage;
  delete (globalThis as any).fetch;
  delete (globalThis as any).navigator;
});
