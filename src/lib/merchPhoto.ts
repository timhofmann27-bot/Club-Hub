/**
 * Darstellung eines Shop-Fotos in der quadratischen Fläche:
 * - `contain`: ganzes Foto eingepasst (Standard, nichts wird abgeschnitten)
 * - `cover`: Ausschnitt – füllt die Fläche, Position in % und Zoom 1–3
 */
export type PhotoFit = 'contain' | 'cover';

export interface PhotoView {
  fit: PhotoFit;
  pos_x: number;
  pos_y: number;
  zoom: number;
}

export const DEFAULT_PHOTO_VIEW: PhotoView = { fit: 'contain', pos_x: 50, pos_y: 50, zoom: 1 };
export const MAX_PHOTO_ZOOM = 3;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Beliebige (DB-/API-)Werte in eine gültige Ansicht überführen. */
export function normalizePhotoView(v: Partial<Record<keyof PhotoView, unknown>> | null | undefined): PhotoView {
  if (!v) return { ...DEFAULT_PHOTO_VIEW };
  return {
    fit: v.fit === 'cover' ? 'cover' : 'contain',
    pos_x: Math.round(clamp(num(v.pos_x, 50), 0, 100) * 10) / 10,
    pos_y: Math.round(clamp(num(v.pos_y, 50), 0, 100) * 10) / 10,
    zoom: Math.round(clamp(num(v.zoom, 1), 1, MAX_PHOTO_ZOOM) * 100) / 100,
  };
}

/** Inline-Stil für das <img> (h-full w-full). */
export function photoStyle(view: PhotoView | null | undefined): {
  objectFit: PhotoFit; objectPosition?: string; transform?: string; transformOrigin?: string;
} {
  const v = normalizePhotoView(view);
  if (v.fit === 'contain') return { objectFit: 'contain' };
  const pos = `${v.pos_x}% ${v.pos_y}%`;
  return {
    objectFit: 'cover',
    objectPosition: pos,
    ...(v.zoom > 1 ? { transform: `scale(${v.zoom})`, transformOrigin: pos } : {}),
  };
}

/**
 * Verschieben per Finger: Pixel-Verschiebung → neue Position in %.
 * Nach rechts ziehen zeigt mehr vom linken Bildteil (Position sinkt).
 * `range` = wie viele Pixel ein Wechsel von 0 % auf 100 % entspricht.
 */
export function dragPhotoView(start: PhotoView, dxPx: number, dyPx: number, rangeX: number, rangeY: number): PhotoView {
  const rx = Math.max(1, rangeX);
  const ry = Math.max(1, rangeY);
  return normalizePhotoView({
    ...start,
    pos_x: start.pos_x - (dxPx / rx) * 100,
    pos_y: start.pos_y - (dyPx / ry) * 100,
  });
}
