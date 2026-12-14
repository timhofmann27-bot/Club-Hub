import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Check, Crop, ImagePlus, Package, Plus, Star, Trash2 } from 'lucide-react';
import Sheet from '../ui/Sheet';
import Button from '../ui/Button';
import Toggle from '../ui/Toggle';
import ActionMenu from '../ui/ActionMenu';
import { Input, Textarea } from '../ui/Field';
import { compressImage } from '../../lib/imageUtils';
import { DEFAULT_SIZES, centsToInput, formatEuro, parseEuroInput } from '../../lib/merchPricing';
import { cn } from '../../lib/utils';
import type { PhotoView } from '../../lib/merchPhoto';
import { PhotoViewEditor, ProductPhoto } from './ProductPhoto';

/**
 * Admin-Bedienung des Club-Hubs direkt im Shop (Handy zuerst):
 * Fotos hinzufügen, Preis setzen, Artikel anlegen und bearbeiten.
 */

export const MAX_PHOTOS = 4;
const TSHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

export interface MerchImage { id: number; url: string; view?: PhotoView }
export interface AdminProduct {
  id: number;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  images: MerchImage[];
  image_view?: PhotoView | null;
  sizes: string[];
  is_active: boolean;
  sort_order?: number;
}

async function jsonFetch<T = any>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || 'Fehler');
  return data as T;
}

/**
 * Fotos verkleinern (Handyfotos sind oft 3–8 MB, Upload-Limit 5 MB) und
 * nacheinander hochladen. Liefert die aktuelle Bildliste oder null.
 */
export async function uploadMerchPhotos(productId: number, files: File[]): Promise<MerchImage[] | null> {
  const list = files.filter((f) => f.type.startsWith('image/'));
  if (list.length === 0) return null;
  const toastId = toast.loading(list.length === 1 ? 'Foto wird hochgeladen …' : `Foto 1 von ${list.length} wird hochgeladen …`);
  let images: MerchImage[] | null = null;
  try {
    for (let i = 0; i < list.length; i++) {
      if (list.length > 1) toast.loading(`Foto ${i + 1} von ${list.length} wird hochgeladen …`, { id: toastId });
      let blob: Blob = list[i];
      try {
        blob = await compressImage(list[i], { maxSize: 1600, quality: 0.85, mimeType: 'image/webp', targetMaxBytes: 800 * 1024 });
      } catch {
        /* Original versuchen, falls der Browser nicht verkleinern kann */
      }
      const res = await fetch(`/api/admin/merch/products/${productId}/images`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': blob.type || 'application/octet-stream' },
        body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Foto-Upload fehlgeschlagen');
      images = data.images;
    }
    toast.success(list.length === 1 ? 'Foto gespeichert' : `${list.length} Fotos gespeichert`, { id: toastId });
  } catch (e: any) {
    toast.error(e?.message || 'Foto-Upload fehlgeschlagen', { id: toastId });
  }
  return images;
}

/** Unsichtbares Datei-Feld: Kamera oder Galerie (Handy fragt selbst). */
export function PhotoInput({ inputRef, multiple = true, onFiles, label = 'Fotos auswählen' }: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  label?: string;
}) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      multiple={multiple}
      className="hidden"
      aria-label={label}
      tabIndex={-1}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (files.length) onFiles(files);
      }}
    />
  );
}

function PriceField({ value, onChange, id, autoFocus }: { value: string; onChange: (v: string) => void; id: string; autoFocus?: boolean }) {
  const valid = value.trim() === '' || parseEuroInput(value) !== null;
  return (
    <div>
      <label htmlFor={id} className="bc-label bc-label--plain">Preis</label>
      <div className="relative mt-2">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0,00"
          aria-invalid={!valid}
          aria-describedby={!valid ? `${id}-err` : undefined}
          className={cn(
            'h-16 w-full rounded-md border bg-surface-elevated pl-4 pr-12 font-display text-3xl font-bold tabular-nums text-text outline-none transition-colors placeholder:text-text-dim focus:border-accent',
            valid ? 'border-border-strong' : 'border-danger',
          )}
        />
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-display text-2xl font-bold text-text-dim" aria-hidden="true">€</span>
      </div>
      {!valid && <p id={`${id}-err`} className="mt-1 text-sm font-medium text-danger">Bitte als Betrag eingeben, z. B. 12,50</p>}
    </div>
  );
}

// ───────────────────────────── Preis ändern ─────────────────────────────

export function PriceSheet({ product, onClose, onSaved }: { product: AdminProduct | null; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (product) setValue(centsToInput(product.price_cents)); }, [product]);

  const save = async () => {
    if (!product) return;
    const cents = parseEuroInput(value);
    if (cents === null) { toast.error('Bitte einen gültigen Preis eingeben'); return; }
    setSaving(true);
    try {
      await jsonFetch(`/api/admin/merch/products/${product.id}`, 'PUT', { price_cents: cents });
      toast.success(`Preis: ${formatEuro(cents)}`);
      onSaved();
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet isOpen={!!product} onClose={onClose} title={product ? `Preis: ${product.name}` : 'Preis'} desktopCenter lockClose={saving}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <PriceField id="merch-price" value={value} onChange={setValue} autoFocus />
        <Button type="submit" block size="lg" icon={Check} loading={saving}>Speichern</Button>
      </form>
    </Sheet>
  );
}

// ───────────────────────────── Neuer Artikel ─────────────────────────────

export function NewProductSheet({ files, onClose, onCreated }: { files: File[] | null; onClose: () => void; onCreated: () => void }) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [tshirt, setTshirt] = useState(false);
  const [showDesc, setShowDesc] = useState(false);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const moreRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (files) {
      setPhotos(files.slice(0, MAX_PHOTOS));
      setName(''); setPrice(''); setTshirt(false); setShowDesc(false); setDescription('');
      if (files.length > MAX_PHOTOS) toast(`Es werden die ersten ${MAX_PHOTOS} Fotos verwendet`);
    }
  }, [files]);

  // Vorschau als data:-URL – die CSP (img-src) erlaubt kein blob:.
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    Promise.all(photos.map((f) => new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve('');
      r.readAsDataURL(f);
    }))).then((urls) => { if (alive) setPreviews(urls); });
    return () => { alive = false; };
  }, [photos]);

  const create = async () => {
    const cents = parseEuroInput(price);
    if (!name.trim()) { toast.error('Bitte einen Namen eingeben'); return; }
    if (cents === null) { toast.error('Bitte einen gültigen Preis eingeben'); return; }
    setSaving(true);
    try {
      const { id } = await jsonFetch<{ id: number }>('/api/admin/merch/products', 'POST', {
        name: name.trim(),
        description: description.trim() || null,
        price_cents: cents,
        sizes: tshirt ? TSHIRT_SIZES : [],
        is_active: true,
      });
      if (photos.length) await uploadMerchPhotos(id, photos);
      toast.success(`„${name.trim()}“ ist im Shop`);
      onCreated();
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet isOpen={!!files} onClose={onClose} title="Neuer Artikel" desktopCenter lockClose={saving}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <ul className="grid grid-cols-4 gap-2" aria-label="Ausgewählte Fotos">
          {previews.map((src, i) => (
            <li key={i} className="relative aspect-square overflow-hidden rounded-md bg-surface-elevated">
              <ProductPhoto src={src} alt={`Foto ${i + 1}`} loading="eager" />
              {i === 0 && <span className="absolute inset-x-0 bottom-0 bg-surface/85 py-0.5 text-center text-micro font-bold uppercase text-text">Haupt</span>}
            </li>
          ))}
          {photos.length < MAX_PHOTOS && (
            <li>
              <button
                type="button"
                onClick={() => moreRef.current?.click()}
                className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border-strong text-text-muted hover:text-text"
                aria-label="Weiteres Foto hinzufügen"
              >
                <ImagePlus className="h-6 w-6" aria-hidden="true" />
              </button>
              <PhotoInput inputRef={moreRef} onFiles={(f) => setPhotos((cur) => [...cur, ...f].slice(0, MAX_PHOTOS))} label="Weiteres Foto auswählen" />
            </li>
          )}
        </ul>

        <Input id="merch-new-name" label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Sticker-Set" autoFocus required />
        <PriceField id="merch-new-price" value={price} onChange={setPrice} />
        <Toggle checked={tshirt} onChange={setTshirt} label="T-Shirt-Größen (S–XXL)" description="Beim Bestellen muss eine Größe gewählt werden" />
        {showDesc ? (
          <Textarea id="merch-new-desc" label="Beschreibung" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Material, Größe, Motiv …" />
        ) : (
          <Button type="button" variant="ghost" size="sm" icon={Plus} onClick={() => setShowDesc(true)}>Beschreibung hinzufügen</Button>
        )}
        <Button type="submit" block size="lg" icon={Check} loading={saving}>Anlegen</Button>
      </form>
    </Sheet>
  );
}

// ───────────────────────────── Bearbeiten ─────────────────────────────

export function EditProductSheet({ product, onClose, onChanged }: { product: AdminProduct | null; onClose: () => void; onChanged: () => void }) {
  const [images, setImages] = useState<MerchImage[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [sizes, setSizes] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [customSize, setCustomSize] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [adjusting, setAdjusting] = useState<MerchImage | null>(null);
  const addRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!product) return;
    setImages(product.images ?? []);
    setName(product.name);
    setDescription(product.description ?? '');
    setPrice(centsToInput(product.price_cents));
    setSizes(product.sizes);
    setActive(product.is_active);
    setCustomSize('');
    setAdjusting(null);
  }, [product]);

  if (!product) return <Sheet isOpen={false} onClose={onClose}><span /></Sheet>;

  const addPhotos = async (files: File[]) => {
    const free = MAX_PHOTOS - images.length;
    if (free <= 0) { toast.error(`Höchstens ${MAX_PHOTOS} Fotos`); return; }
    setBusyPhoto(true);
    const result = await uploadMerchPhotos(product.id, files.slice(0, free));
    if (result) setImages(result);
    setBusyPhoto(false);
    onChanged();
  };
  const photoAction = async (img: MerchImage, action: 'main' | 'delete') => {
    setBusyPhoto(true);
    try {
      const r = action === 'main'
        ? await jsonFetch<{ images: MerchImage[] }>(`/api/admin/merch/products/${product.id}/images/${img.id}/main`, 'POST')
        : await jsonFetch<{ images: MerchImage[] }>(`/api/admin/merch/products/${product.id}/images/${img.id}`, 'DELETE');
      setImages(r.images);
      toast.success(action === 'main' ? 'Hauptfoto gesetzt' : 'Foto gelöscht');
      onChanged();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusyPhoto(false);
    }
  };

  const saveView = async (img: MerchImage, view: PhotoView) => {
    setBusyPhoto(true);
    try {
      const r = await jsonFetch<{ images: MerchImage[] }>(`/api/admin/merch/products/${product.id}/images/${img.id}/view`, 'PUT', view);
      setImages(r.images);
      setAdjusting(null);
      toast.success('Foto angepasst');
      onChanged();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusyPhoto(false);
    }
  };

  const allSizes = [...DEFAULT_SIZES, ...sizes.filter((s) => !DEFAULT_SIZES.includes(s))];
  const save = async () => {
    const cents = parseEuroInput(price);
    if (!name.trim()) { toast.error('Bitte einen Namen eingeben'); return; }
    if (cents === null) { toast.error('Bitte einen gültigen Preis eingeben'); return; }
    setSaving(true);
    try {
      await jsonFetch(`/api/admin/merch/products/${product.id}`, 'PUT', {
        name: name.trim(),
        description: description.trim() || null,
        price_cents: cents,
        sizes: [...DEFAULT_SIZES.filter((s) => sizes.includes(s)), ...sizes.filter((s) => !DEFAULT_SIZES.includes(s))],
        is_active: active,
      });
      toast.success('Gespeichert');
      onChanged();
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet isOpen onClose={onClose} title={adjusting ? 'Foto anpassen' : 'Artikel bearbeiten'} desktopCenter lockClose={saving || busyPhoto}>
      {adjusting ? (
        <PhotoViewEditor
          src={adjusting.url}
          initial={adjusting.view}
          saving={busyPhoto}
          onCancel={() => setAdjusting(null)}
          onSave={(v) => saveView(adjusting, v)}
        />
      ) : (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <fieldset>
          <legend className="bc-label bc-label--plain mb-2">Fotos ({images.length}/{MAX_PHOTOS})</legend>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {images.map((img, i) => (
              <li key={img.id} className="relative aspect-square overflow-hidden rounded-md bg-surface-elevated">
                <button
                  type="button"
                  onClick={() => setAdjusting(img)}
                  className="block h-full w-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  aria-label={`Foto ${i + 1} anpassen`}
                >
                  <ProductPhoto src={img.url} view={img.view} alt="" />
                </button>
                {i === 0 && <span className="absolute inset-x-0 bottom-0 bg-surface/85 py-0.5 text-center text-micro font-bold uppercase text-text">Haupt</span>}
                <div className="absolute right-0.5 top-0.5 rounded-md bg-surface/85 backdrop-blur-sm">
                  <ActionMenu
                    triggerLabel={`Foto ${i + 1} bearbeiten`}
                    align="end"
                    items={[
                      { label: 'Ausschnitt anpassen', icon: Crop, onClick: () => setAdjusting(img) },
                      ...(i > 0 ? [{ label: 'Als Hauptfoto', icon: Star, onClick: () => photoAction(img, 'main') }] : []),
                      { label: 'Foto löschen', icon: Trash2, danger: true, onClick: () => photoAction(img, 'delete') },
                    ]}
                  />
                </div>
              </li>
            ))}
            {images.length < MAX_PHOTOS && (
              <li>
                <button
                  type="button"
                  disabled={busyPhoto}
                  onClick={() => addRef.current?.click()}
                  className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border-strong text-text-muted hover:text-text disabled:opacity-50"
                  aria-label="Foto hinzufügen"
                >
                  <Camera className="h-6 w-6" aria-hidden="true" />
                </button>
                <PhotoInput inputRef={addRef} onFiles={addPhotos} label="Foto für den Artikel auswählen" />
              </li>
            )}
          </ul>
        </fieldset>

        <Input id="merch-edit-name" label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
        <PriceField id="merch-edit-price" value={price} onChange={setPrice} />
        <Textarea id="merch-edit-desc" label="Beschreibung (optional)" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />

        <fieldset>
          <legend className="bc-label bc-label--plain mb-2">Größen (keine = ohne Größe)</legend>
          <div className="flex flex-wrap gap-2">
            {allSizes.map((s) => {
              const on = sizes.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSizes((cur) => (on ? cur.filter((x) => x !== s) : [...cur, s]))}
                  className={cn(
                    'min-h-11 min-w-12 rounded-md border px-3 font-display text-sm font-bold transition-colors',
                    on ? 'border-accent bg-accent text-accent-foreground' : 'border-border-strong bg-surface-elevated text-text-muted hover:text-text',
                  )}
                >
                  {s}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-end gap-2">
            <Input
              id="merch-edit-size"
              label="Eigene Größe"
              value={customSize}
              maxLength={12}
              onChange={(e) => setCustomSize(e.target.value)}
              placeholder="z. B. Kinder 140"
              wrapperClassName="flex-1"
            />
            <Button
              type="button"
              variant="secondary"
              icon={Plus}
              disabled={!customSize.trim()}
              onClick={() => { const s = customSize.trim(); if (s && !sizes.includes(s)) setSizes([...sizes, s]); setCustomSize(''); }}
            >
              Dazu
            </Button>
          </div>
        </fieldset>

        <Toggle checked={active} onChange={setActive} label="Im Shop sichtbar" description="Ausgeblendete Artikel sehen nur Admins (gedimmt)." />
        <Button type="submit" block size="lg" icon={Check} loading={saving}>Speichern</Button>
      </form>
      )}
    </Sheet>
  );
}

export function NoPhoto({ className }: { className?: string }) {
  return (
    <span className={cn('flex h-full w-full items-center justify-center bg-surface-elevated text-text-dim', className)}>
      <Package className="h-10 w-10" aria-hidden="true" />
    </span>
  );
}
