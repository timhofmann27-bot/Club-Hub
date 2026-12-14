import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGonePushSubscription, pushErrorReason } from '../src/api/pushDelivery.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('404 und 410 sind tote Subscriptions', () => {
  assert.equal(isGonePushSubscription({ statusCode: 404 }), true);
  assert.equal(isGonePushSubscription({ statusCode: 410, body: '{"reason":"Unregistered"}' }), true);
});

test('Apple BadJwtToken behält die Subscription', () => {
  const error = { statusCode: 403, body: '{"reason":"BadJwtToken"}' };
  assert.equal(pushErrorReason(error), 'BadJwtToken');
  assert.equal(isGonePushSubscription(error), false);
});

test('VapidPkHashMismatch wird verworfen', () => {
  assert.equal(
    isGonePushSubscription({ statusCode: 403, body: '{"reason":"VapidPkHashMismatch"}' }),
    true
  );
});

test('push.ts nutzt keine .local-VAPID-Subject-Adresse', () => {
  const src = readFileSync(path.join(repoRoot, 'src/api/routes/push.ts'), 'utf8');
  assert.equal(src.includes('club-hub.local'), false);
  assert.match(src, /process\.env\.VAPID_SUBJECT/);
  assert.doesNotMatch(src, /@club-hub\.pro/);
  assert.equal(src.includes('isGonePushSubscription'), true);
});
