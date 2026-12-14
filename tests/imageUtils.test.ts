import test from 'node:test';
import assert from 'node:assert/strict';
import { compressImage } from '../src/lib/imageUtils.ts';

test('imageUtils: compressImage exportiert Funktion', () => {
  assert.equal(typeof compressImage, 'function');
});
