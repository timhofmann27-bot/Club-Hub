import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_APK_URL,
  ANDROID_RELEASE,
  ANDROID_RELEASES_URL,
  formatBytes,
  formatReleaseDate,
} from '../src/lib/androidRelease.ts';

test('Download-Adresse ist HTTPS und zeigt auf das Release-Asset', () => {
  assert.match(ANDROID_APK_URL, /^https:\/\//);
  assert.ok(ANDROID_APK_URL.endsWith('/releases/latest/download/Vereinsrunde.apk'));
  assert.ok(ANDROID_RELEASES_URL.startsWith('https://'));
});

test('Release-Angaben sind vollständig und plausibel', () => {
  assert.match(ANDROID_RELEASE.version, /^\d+\.\d+\.\d+$/);
  assert.ok(ANDROID_RELEASE.versionCode >= 1);
  assert.match(ANDROID_RELEASE.releasedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(ANDROID_RELEASE.sizeBytes > 0);
  // Ein falscher Hash fällt hier auf, statt erst beim Nutzer.
  assert.match(ANDROID_RELEASE.sha256, /^[0-9a-f]{64}$/);
});

test('Größe wird deutsch formatiert', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(860160), '840 KB');
  assert.equal(formatBytes(1148559), '1,1 MB');
  assert.equal(formatBytes(Number.NaN), '–');
});

test('Build-Datum wird als deutscher Text ausgegeben', () => {
  assert.equal(formatReleaseDate('2026-12-14'), '14. Dezember 2026');
  assert.equal(formatReleaseDate('kaputt'), 'kaputt');
});
