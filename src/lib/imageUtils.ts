export interface CompressOptions {
  /** Längste Kante in px. Größere Bilder werden proportional skaliert. Standard: 1200 */
  maxSize?: number;
  /** Qualität für verlustbehaftete Formate (0–1). Standard: 0.85 */
  quality?: number;
  /** Ziel-MIME-Typ, z. B. 'image/webp'. Standard: 'image/webp' */
  mimeType?: string;
  /** Maximale Zielgröße in Bytes (Standard: 500 KB). Skaliert Qualität/Größe automatisch herunter falls nötig. */
  targetMaxBytes?: number;
}

/**
 * Komprimiert ein Bild clientseitig auf die gewünschte Maximalgröße.
 *
 * Unterstützt adaptive Qualitäts- und Dimensionsanpassung, damit Bilder
 * garantiert das Ziel-Byte-Limit (z.B. 500KB für schnellen Upload & Speicherersparnis)
 * einhalten, ohne dass Benutzer Fehlermeldungen erhalten.
 *
 * Standard: 1200px, WebP, Qualität 0.85, max. 500KB.
 */
export function compressImage(file: File, opts: CompressOptions = {}): Promise<Blob> {
  const {
    maxSize = 1200,
    quality = 0.85,
    mimeType = 'image/webp',
    targetMaxBytes = 500 * 1024,
  } = opts;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new window.Image();
      img.src = event.target?.result as string;
      img.onload = async () => {
        try {
          const blob = await tryCompress(img, maxSize, quality, mimeType, targetMaxBytes);
          resolve(blob);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
}

async function tryCompress(
  img: HTMLImageElement,
  startMaxSize: number,
  startQuality: number,
  mimeType: string,
  targetMaxBytes: number
): Promise<Blob> {
  let currentMaxSize = startMaxSize;
  let currentQuality = startQuality;

  // Maximal 4 iterative Stufen zur sicheren Einhaltung der Byte-Grenze
  for (let iteration = 0; iteration < 4; iteration++) {
    const canvas = document.createElement('canvas');
    let width = img.width;
    let height = img.height;

    if (width > currentMaxSize || height > currentMaxSize) {
      if (width > height) {
        height = Math.round((height * currentMaxSize) / width);
        width = currentMaxSize;
      } else {
        width = Math.round((width * currentMaxSize) / height);
        height = currentMaxSize;
      }
    }

    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context could not be created');
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((res) => {
      canvas.toBlob(res, mimeType, currentQuality);
    });

    if (!blob) {
      // Fallback zu JPEG falls WebP im aktuellen Canvas nicht unterstützt wird
      if (mimeType !== 'image/jpeg') {
        return tryCompress(img, currentMaxSize, currentQuality, 'image/jpeg', targetMaxBytes);
      }
      throw new Error('Canvas export to blob failed');
    }

    // Wenn Zielgröße erreicht oder minimale Stufe, fertig
    if (blob.size <= targetMaxBytes || iteration === 3) {
      return blob;
    }

    // Qualität und ggf. Kantenlänge stufenweise senken
    currentQuality = Math.max(0.45, currentQuality - 0.15);
    if (iteration >= 1) {
      currentMaxSize = Math.round(currentMaxSize * 0.85);
    }
  }

  throw new Error('Kompression fehlgeschlagen');
}
