/**
 * QR-Erkennung aus dem Kamera-Videobild (Admin-Scanner `/checkin`).
 *
 * - Bevorzugt das native `BarcodeDetector` (Chrome/Android, macOS).
 * - Fallback (v. a. iOS Safari): jsQR, lazy geladen aus `jsqrDecode.ts` —
 *   eigener Async-Chunk, der nur auf Geräten ohne nativen Detector anfällt.
 *
 * Der Event-QR des Servers ist rot auf fast Schwarz (invertierter Kontrast).
 * jsQR probiert beide Kontraste; für den nativen Detector wird abwechselnd
 * das Originalbild und ein invertiertes Frame geprüft.
 */

export type QrDecoderKind = 'native' | 'jsqr';

export interface QrDetector {
  kind: QrDecoderKind;
  /** Liefert den QR-Inhalt des aktuellen Video-Frames oder `null`. */
  detect(video: HTMLVideoElement): Promise<string | null>;
}

// `BarcodeDetector` ist (noch) nicht in lib.dom — schmale lokale Typen.
interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
}
interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

/** Frames werden auf höchstens diese Kantenlänge verkleinert (Tempo auf älteren iPhones). */
const MAX_FRAME_SIDE = 640;

function createFrameGrabber() {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  return (video: HTMLVideoElement): ImageData | null => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!ctx || !vw || !vh) return null;
    const scale = Math.min(1, MAX_FRAME_SIDE / Math.max(vw, vh));
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(video, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  };
}

function invertInPlace(image: ImageData): ImageData {
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  return image;
}

async function getNativeDetectorCtor(): Promise<NativeBarcodeDetectorCtor | null> {
  const Ctor = (globalThis as { BarcodeDetector?: NativeBarcodeDetectorCtor }).BarcodeDetector;
  if (typeof Ctor !== 'function') return null;
  try {
    const formats = Ctor.getSupportedFormats ? await Ctor.getSupportedFormats() : ['qr_code'];
    return formats.includes('qr_code') ? Ctor : null;
  } catch {
    return null;
  }
}

/**
 * Erzeugt den passenden Detector. Wirft nur, wenn der jsQR-Chunk nicht
 * geladen werden kann (z. B. offline ohne Cache).
 */
export async function createQrDetector(): Promise<QrDetector> {
  const grabFrame = createFrameGrabber();
  const NativeCtor = await getNativeDetectorCtor();

  if (NativeCtor) {
    const detector = new NativeCtor({ formats: ['qr_code'] });
    let tick = 0;
    return {
      kind: 'native',
      async detect(video) {
        tick += 1;
        try {
          if (tick % 2 === 1) {
            const codes = await detector.detect(video);
            return codes[0]?.rawValue || null;
          }
          const frame = grabFrame(video);
          if (!frame) return null;
          const codes = await detector.detect(invertInPlace(frame));
          return codes[0]?.rawValue || null;
        } catch {
          // z. B. Video noch nicht bereit — nächster Frame versucht es erneut.
          return null;
        }
      },
    };
  }

  const { decodeQrRgba } = await import('./jsqrDecode.ts');
  return {
    kind: 'jsqr',
    async detect(video) {
      const frame = grabFrame(video);
      if (!frame) return null;
      return decodeQrRgba(frame.data, frame.width, frame.height);
    },
  };
}

export type CameraFailure = 'denied' | 'unavailable' | 'insecure' | 'error';

/** Übersetzt getUserMedia-/Umgebungsfehler in Status + klare deutsche Meldung. */
export function describeCameraError(err: unknown): { status: CameraFailure; message: string } {
  const name = (err as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return {
        status: 'denied',
        message:
          'Kamerazugriff verweigert. Erlaube die Kamera in den Browser-Einstellungen (iPhone: Einstellungen → Safari → Kamera) und tippe auf „Erneut versuchen“ – oder gib den Link unten manuell ein.',
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return {
        status: 'unavailable',
        message: 'Keine Kamera gefunden. Gib den Check-in-Link unten manuell ein.',
      };
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        status: 'error',
        message: 'Die Kamera wird gerade von einer anderen App verwendet. Schließe diese und versuche es erneut.',
      };
    default:
      return {
        status: 'error',
        message: 'Kamera konnte nicht gestartet werden. Gib den Check-in-Link unten manuell ein.',
      };
  }
}

export const INSECURE_CONTEXT_MESSAGE =
  'Die Kamera ist nur über eine sichere Verbindung (HTTPS) verfügbar. Gib den Check-in-Link unten manuell ein.';
export const NO_CAMERA_API_MESSAGE =
  'Dieser Browser unterstützt keinen Kamerazugriff. Gib den Check-in-Link unten manuell ein.';
export const DECODER_LOAD_MESSAGE =
  'Der QR-Decoder konnte nicht geladen werden (offline?). Gib den Check-in-Link unten manuell ein.';

/** Rückkamera bevorzugt; ohne passende Kamera (Laptop) jede verfügbare. */
export async function openCamera(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    throw err;
  }
}
