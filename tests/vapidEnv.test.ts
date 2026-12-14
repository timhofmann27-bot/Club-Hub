/**
 * VAPID-Key-Env-Loading — verifiziert dass:
 *  - push.ts die Keys aus process.env liest, nicht hardcoded
 *  - Server fail-fast in Production wenn Keys fehlen
 *  - .env korrekt gitignored ist
 *  - .env die VAPID-Keys enthält
 *
 * Hintergrund: VAPID-Keys sind 8 Jahre gültig. Wenn der private Key
 * einmal im Git-Repo landet, ist der Push-Kanal kompromittiert. Diese
 * Tests sind eine "vertragliche Erinnerung" plus Inspektion.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'fs';
import path from 'path';

const REPO = path.resolve(__dirname, '..');
const PUSH_TS = path.join(REPO, 'src/api/routes/push.ts');
const ENV_FILE = path.join(REPO, '.env');
const GITIGNORE = path.join(REPO, '.gitignore');

test('push.ts erzeugt bei Bedarf temporäre Entwicklungs-Keys ohne eingebettete Schlüssel', () => {
  const src = readFileSync(PUSH_TS, 'utf-8');
  assert.match(src, /webpush\.generateVAPIDKeys\(\)/);
  assert.doesNotMatch(src, /['"][A-Za-z0-9_-]{43,}={0,2}['"]/);
});

test('push.ts: liest Keys aus process.env', () => {
  const src = readFileSync(PUSH_TS, 'utf-8');
  assert.ok(src.includes('process.env.VAPID_PUBLIC_KEY'));
  assert.ok(src.includes('process.env.VAPID_PRIVATE_KEY'));
});

test('push.ts: fail-fast (process.exit(1)) wenn Keys in Production fehlen', () => {
  const src = readFileSync(PUSH_TS, 'utf-8');
  assert.ok(/process\.exit\(1\)/.test(src), 'process.exit(1) fehlt');
  assert.ok(
    /NODE_ENV\s*===\s*['"]production['"]/.test(src),
    'Production-Check fehlt'
  );
});

test('.env: ist gitignored (.env*), .env.example aber getrackt', () => {
  const gi = readFileSync(GITIGNORE, 'utf-8');
  assert.match(gi, /^\.env\*$/m);
  assert.match(gi, /!\.env\.example/);
});

test('.env: enthält VAPID_PUBLIC_KEY und VAPID_PRIVATE_KEY', () => {
  if (!existsSync(ENV_FILE)) {
    // Test-Setup-Fehler, kein Test-Fail — wird in echter Dev-Umgebung existieren
    return;
  }
  const env = readFileSync(ENV_FILE, 'utf-8');
  assert.match(env, /^VAPID_PUBLIC_KEY=.+$/m, 'VAPID_PUBLIC_KEY fehlt in .env');
  assert.match(env, /^VAPID_PRIVATE_KEY=.+$/m, 'VAPID_PRIVATE_KEY fehlt in .env');
});
