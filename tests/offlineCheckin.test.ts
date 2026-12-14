/**
 * Offline-Checkin-Queue (H2) — testet enqueueCheckin / getPendingCheckins /
 * removeCheckin mit localStorage-Stub:
 *  - Roundtrip einreihen → lesen
 *  - Duplikate (Token + eventId) werden ignoriert
 *  - remove entfernt gezielt
 *  - localStorage-Fehler (Private Mode) werfen nicht
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enqueueCheckin,
  getPendingCheckins,
  removeCheckin,
  submitCheckin,
} from '../src/lib/offlineCheckin.ts';

function makeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
}

test('offlineCheckin: Roundtrip einreihen → lesen', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueCheckin({ eventId: 7, token: 'abc', queuedAt: '2026-08-15T10:00:00Z' });
  const queue = getPendingCheckins();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].eventId, 7);
  assert.equal(queue[0].token, 'abc');
  delete (globalThis as any).localStorage;
});

test('offlineCheckin: Duplikate (Token + eventId) werden ignoriert', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueCheckin({ eventId: 7, token: 'abc', queuedAt: 'a' });
  enqueueCheckin({ eventId: 7, token: 'abc', queuedAt: 'b' });
  enqueueCheckin({ eventId: 7, token: 'andere', queuedAt: 'c' });
  enqueueCheckin({ eventId: 8, token: 'abc', queuedAt: 'd' });
  assert.equal(getPendingCheckins().length, 3);
  delete (globalThis as any).localStorage;
});

test('offlineCheckin: remove entfernt nur den passenden Eintrag', () => {
  (globalThis as any).localStorage = makeLocalStorage();
  enqueueCheckin({ eventId: 7, token: 'abc', queuedAt: 'a' });
  enqueueCheckin({ eventId: 8, token: 'xyz', queuedAt: 'b' });
  removeCheckin(7, 'abc');
  const queue = getPendingCheckins();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].eventId, 8);
  delete (globalThis as any).localStorage;
});

test('offlineCheckin: leere/korrupte Queue → [] statt Crash', () => {
  const ls = makeLocalStorage();
  (globalThis as any).localStorage = ls;
  assert.deepEqual(getPendingCheckins(), []);
  ls.setItem('club-hub-checkin-queue-v1', '{kaputt');
  assert.deepEqual(getPendingCheckins(), []);
  ls.setItem('club-hub-checkin-queue-v1', JSON.stringify({ not: 'an array' }));
  assert.deepEqual(getPendingCheckins(), []);
  delete (globalThis as any).localStorage;
});

test('offlineCheckin: localStorage-Fehler (Private Mode) werfen nicht', () => {
  const throwingLs = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => { throw new Error('SecurityError'); },
  };
  (globalThis as any).localStorage = throwingLs;
  assert.doesNotThrow(() => enqueueCheckin({ eventId: 7, token: 'abc', queuedAt: 'a' }));
  assert.deepEqual(getPendingCheckins(), []);
  assert.doesNotThrow(() => removeCheckin(7, 'abc'));
  delete (globalThis as any).localStorage;
});

// ── submitCheckin: nur Verbindungsfehler einreihen ─────────────────────
function withEnv(opts: { onLine?: boolean; fetch?: typeof fetch }, fn: () => Promise<void>) {
  return async () => {
    const g = globalThis as any;
    const prevFetch = g.fetch;
    const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    g.localStorage = makeLocalStorage();
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: opts.onLine ?? true }, configurable: true });
    g.fetch = opts.fetch ?? (async () => { throw new Error('fetch nicht erwartet'); });
    try {
      await fn();
    } finally {
      g.fetch = prevFetch;
      if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
      else delete g.navigator;
      delete g.localStorage;
    }
  };
}

const reply = (status: number, body: string) => async () =>
  new Response(body, { status, headers: { 'Content-Type': status < 300 || body.startsWith('{') ? 'application/json' : 'text/html' } });

test('submitCheckin: offline → queued, ohne fetch', withEnv({ onLine: false }, async () => {
  const r = await submitCheckin(7, 'abc');
  assert.deepEqual(r, { ok: false, queued: true });
  assert.equal(getPendingCheckins().length, 1);
}));

test('submitCheckin: Netzwerkfehler → queued', withEnv({ fetch: async () => { throw new TypeError('Failed to fetch'); } }, async () => {
  const r = await submitCheckin(7, 'abc');
  assert.deepEqual(r, { ok: false, queued: true });
  assert.equal(getPendingCheckins().length, 1);
}));

test('submitCheckin: 502 mit HTML-Seite → error, Queue bleibt leer', withEnv({ fetch: reply(502, '<html>Bad Gateway</html>') as any }, async () => {
  const r = await submitCheckin(7, 'abc');
  assert.equal(r.ok, false);
  assert.ok('error' in r && /nicht erreichbar/.test(r.error));
  assert.equal(getPendingCheckins().length, 0);
}));

test('submitCheckin: 400 mit Server-Meldung → genau diese Meldung', withEnv({ fetch: reply(400, JSON.stringify({ error: 'Token abgelaufen' })) as any }, async () => {
  const r = await submitCheckin(7, 'abc');
  assert.deepEqual(r, { ok: false, error: 'Token abgelaufen' });
  assert.equal(getPendingCheckins().length, 0);
}));

test('submitCheckin: 200 → ok mit Titel (Fallback „Aktion“)', async () => {
  await withEnv({ fetch: reply(200, JSON.stringify({ eventTitle: 'Sommerlager' })) as any }, async () => {
    assert.deepEqual(await submitCheckin(7, 'abc'), { ok: true, eventTitle: 'Sommerlager' });
  })();
  await withEnv({ fetch: reply(200, 'kein json') as any }, async () => {
    assert.deepEqual(await submitCheckin(7, 'abc'), { ok: true, eventTitle: 'Aktion' });
  })();
});
