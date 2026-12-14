import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhotoView, photoStyle, dragPhotoView, DEFAULT_PHOTO_VIEW } from '../src/lib/merchPhoto.ts';

test('Standard ist „ganzes Foto“, ungültige Werte werden begrenzt', () => {
  assert.deepEqual(normalizePhotoView(null), DEFAULT_PHOTO_VIEW);
  assert.deepEqual(normalizePhotoView({ fit: 'quatsch', pos_x: -20, pos_y: 180, zoom: 9 }), { fit: 'contain', pos_x: 0, pos_y: 100, zoom: 3 });
  assert.deepEqual(normalizePhotoView({ fit: 'cover', pos_x: '30' as any, zoom: NaN }), { fit: 'cover', pos_x: 50, pos_y: 50, zoom: 1 });
});

test('Darstellung: einpassen bzw. Ausschnitt mit Position und Zoom', () => {
  assert.deepEqual(photoStyle(undefined), { objectFit: 'contain' });
  assert.deepEqual(photoStyle({ fit: 'cover', pos_x: 20, pos_y: 70, zoom: 1 }), { objectFit: 'cover', objectPosition: '20% 70%' });
  assert.deepEqual(photoStyle({ fit: 'cover', pos_x: 20, pos_y: 70, zoom: 2 }), {
    objectFit: 'cover', objectPosition: '20% 70%', transform: 'scale(2)', transformOrigin: '20% 70%',
  });
});

test('Ziehen verschiebt den Ausschnitt gegen die Fingerrichtung und bleibt in 0–100 %', () => {
  const start = { fit: 'cover' as const, pos_x: 50, pos_y: 50, zoom: 1 };
  assert.deepEqual(dragPhotoView(start, 100, -50, 200, 200), { fit: 'cover', pos_x: 0, pos_y: 75, zoom: 1 });
  assert.equal(dragPhotoView(start, -1000, 0, 200, 200).pos_x, 100);
});
