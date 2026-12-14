/**
 * jsQR-Fallback (iOS Safari) — decodeQrRgba:
 *  - Event-QR in den echten Server-Farben (rot #ef4444 auf #070708, also
 *    invertierter Kontrast, siehe /api/public/checkin-qr) wird gelesen
 *  - klassischer Schwarz-auf-Weiß-QR wird gelesen
 *  - Bild ohne QR → null
 *
 * Die QR-Matrix kommt aus derselben Bibliothek (`qrcode`), die auch der
 * Server zum Rendern nutzt; gerastert wird hier direkt in ein RGBA-Array.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import { decodeQrRgba } from '../src/lib/jsqrDecode.ts';

type Rgb = [number, number, number];

const CHECKIN_URL =
  'https://orga.example.de/checkin/42?token=eyJldmVudElkIjo0MiwidGltZXN0YW1wIjoxNzAwMDAwMDAwMDAwLCJobWFjIjoiYWJjIn0';

/**
 * Rastert einen QR (Modulgröße `scale`, Ruhezone `margin` Module wie beim
 * Server) mittig auf eine Fläche in `surround`-Farbe — ähnlich dem
 * Check-in-Modal, in dem der QR auf der App-Oberfläche liegt.
 */
function renderQr(text: string, dark: Rgb, light: Rgb, surround: Rgb, scale = 5, margin = 2) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const qrPx = (size + margin * 2) * scale;
  const canvas = qrPx + 80;
  const offset = 40;
  const data = new Uint8ClampedArray(canvas * canvas * 4);

  for (let y = 0; y < canvas; y++) {
    for (let x = 0; x < canvas; x++) {
      let color = surround;
      const qx = x - offset;
      const qy = y - offset;
      if (qx >= 0 && qy >= 0 && qx < qrPx && qy < qrPx) {
        const col = Math.floor(qx / scale) - margin;
        const row = Math.floor(qy / scale) - margin;
        const inMatrix = col >= 0 && row >= 0 && col < size && row < size;
        color = inMatrix && qr.modules.get(row, col) ? dark : light;
      }
      const i = (y * canvas + x) * 4;
      data[i] = color[0];
      data[i + 1] = color[1];
      data[i + 2] = color[2];
      data[i + 3] = 255;
    }
  }
  return { data, width: canvas, height: canvas };
}

test('jsqrDecode: Event-QR in Server-Farben (rot auf Schwarz, invertiert) wird gelesen', () => {
  const img = renderQr(CHECKIN_URL, [0xef, 0x44, 0x44], [0x07, 0x07, 0x08], [0x14, 0x13, 0x10]);
  assert.equal(decodeQrRgba(img.data, img.width, img.height), CHECKIN_URL);
});

test('jsqrDecode: klassischer Schwarz-auf-Weiß-QR wird gelesen', () => {
  const img = renderQr(CHECKIN_URL, [0, 0, 0], [255, 255, 255], [255, 255, 255]);
  assert.equal(decodeQrRgba(img.data, img.width, img.height), CHECKIN_URL);
});

test('jsqrDecode: Bild ohne QR → null', () => {
  const width = 120;
  const height = 120;
  const data = new Uint8ClampedArray(width * height * 4).fill(128);
  assert.equal(decodeQrRgba(data, width, height), null);
});
