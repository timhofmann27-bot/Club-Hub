import { useEffect, useRef, useState } from 'react';
import { Move, RotateCcw, ZoomIn } from 'lucide-react';
import Button from '../ui/Button';
import { DEFAULT_PHOTO_VIEW, MAX_PHOTO_ZOOM, dragPhotoView, normalizePhotoView, photoStyle, type PhotoView } from '../../lib/merchPhoto';
import { cn } from '../../lib/utils';

/**
 * Shop-Foto in einer (quadratischen) Fläche: ganzes Foto eingepasst oder der
 * vom Admin gewählte Ausschnitt. Der Rahmen kommt vom Aufrufer
 * (z. B. `aspect-square overflow-hidden bg-surface-elevated`).
 */
export function ProductPhoto({
  src, view, alt = '', className, imgClassName, loading = 'lazy',
}: {
  src: string;
  view?: Partial<PhotoView> | null;
  alt?: string;
  className?: string;
  imgClassName?: string;
  loading?: 'lazy' | 'eager';
}) {
  const v = normalizePhotoView(view);
  return (
    <span className={cn('block h-full w-full overflow-hidden', v.fit === 'contain' && 'p-2', className)}>
      <img src={src} alt={alt} loading={loading} draggable={false} className={cn('h-full w-full', imgClassName)} style={photoStyle(v)} />
    </span>
  );
}

/**
 * Ansicht „Foto anpassen“ (im Bearbeiten-Sheet): ganzes Foto oder Ausschnitt,
 * Ausschnitt per Finger verschieben und per Regler zoomen.
 */
export function PhotoViewEditor({
  src, initial, saving, onCancel, onSave,
}: {
  src: string;
  initial: PhotoView | null | undefined;
  saving: boolean;
  onCancel: () => void;
  onSave: (view: PhotoView) => void;
}) {
  const [view, setView] = useState<PhotoView>(() => normalizePhotoView(initial));
  const frameRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => { setView(normalizePhotoView(initial)); }, [src, initial]);

  const cover = view.fit === 'cover';
  const setFit = (fit: PhotoView['fit']) => setView((v) => ({ ...v, fit }));

  // Verschieben per Finger/Maus. Nativ und mit stopPropagation, weil das
  // Sheet selbst (framer drag) sonst die Geste als „nach unten schließen“ nimmt.
  useEffect(() => {
    const el = frameRef.current;
    if (!el || !cover) return;
    let drag: { x: number; y: number; start: PhotoView; id: number } | null = null;
    const down = (e: PointerEvent) => {
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, start: viewRef.current, id: e.pointerId };
    };
    const move = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      e.stopPropagation();
      const size = el.clientWidth || 300;
      // Bei stärkerem Zoom verschiebt derselbe Fingerweg weniger Prozent
      const range = size * (0.6 + drag.start.zoom * 0.4);
      setView(dragPhotoView(drag.start, e.clientX - drag.x, e.clientY - drag.y, range, range));
    };
    const up = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = null; };
    const stopTouch = (e: TouchEvent) => e.stopPropagation();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('touchstart', stopTouch, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('touchstart', stopTouch);
    };
  }, [cover]);

  const segBtn = (on: boolean) => cn(
    'min-h-11 flex-1 rounded-md px-3 font-display text-sm font-bold transition-colors',
    on ? 'bg-accent text-accent-foreground' : 'text-text-muted hover:text-text',
  );

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Darstellung" className="flex gap-1 rounded-lg border border-border bg-surface-elevated p-1">
        <button type="button" aria-pressed={!cover} onClick={() => setFit('contain')} className={segBtn(!cover)}>Ganzes Foto</button>
        <button type="button" aria-pressed={cover} onClick={() => setFit('cover')} className={segBtn(cover)}>Ausschnitt</button>
      </div>

      <div
        ref={frameRef}
        data-no-swipe
        className={cn(
          'relative mx-auto aspect-square w-full max-w-[min(100%,40dvh)] select-none overflow-hidden rounded-lg border border-border bg-surface-elevated',
          cover && 'cursor-grab touch-none active:cursor-grabbing',
        )}
        aria-label={cover ? 'Vorschau – zum Verschieben ziehen' : 'Vorschau'}
        role="img"
      >
        <ProductPhoto src={src} view={view} loading="eager" />
        {cover && (
          <span className="pointer-events-none absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-md bg-surface/85 px-2 py-1 text-xs font-semibold text-text backdrop-blur-sm">
            <Move className="h-3.5 w-3.5" aria-hidden="true" /> Ziehen zum Verschieben
          </span>
        )}
      </div>

      {cover ? (
        <div>
          <label htmlFor="merch-photo-zoom" className="bc-label bc-label--plain mb-1 flex items-center gap-1.5">
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" /> Zoom {Math.round(view.zoom * 100)} %
          </label>
          <input
            id="merch-photo-zoom"
            type="range"
            min={1}
            max={MAX_PHOTO_ZOOM}
            step={0.05}
            value={view.zoom}
            onChange={(e) => setView((v) => normalizePhotoView({ ...v, zoom: Number(e.target.value) }))}
            className="h-11 w-full accent-accent"
          />
        </div>
      ) : (
        <p className="text-sm text-text-dim">Das ganze Foto wird eingepasst – nichts wird abgeschnitten.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" icon={RotateCcw} onClick={() => setView({ ...DEFAULT_PHOTO_VIEW, fit: view.fit })}>
          Zurücksetzen
        </Button>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>Zurück</Button>
          <Button type="button" onClick={() => onSave(view)} loading={saving}>Speichern</Button>
        </div>
      </div>
    </div>
  );
}
