/**
 * jsQR-Fallback-Decoder für Browser ohne `BarcodeDetector` (v. a. iOS Safari).
 *
 * Dieses Modul darf NUR per dynamischem `import()` geladen werden (siehe
 * `qrCamera.ts`) — so landet jsQR in einem eigenen Async-Chunk und belastet
 * weder den Haupt-Bundle noch Geräte mit nativem Detector.
 */
import jsQR from 'jsqr';

/**
 * Dekodiert einen QR-Code aus RGBA-Pixeldaten.
 *
 * `attemptBoth`: Der Event-QR des Servers ist rot (#ef4444) auf fast Schwarz
 * (#070708) — die Module sind HELLER als der Hintergrund (invertierter
 * Kontrast). Ohne Inversionsversuch würde jsQR diesen Code nie finden.
 */
export function decodeQrRgba(data: Uint8ClampedArray, width: number, height: number): string | null {
  const result = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return result?.data ? result.data : null;
}
