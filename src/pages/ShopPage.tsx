import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import {
  Package, ShoppingBag, Minus, Plus, Trash2, Coins, MapPin, Check, X, Hourglass, Truck, ChevronRight, History,
  Camera, Pencil, EyeOff, Euro, ClipboardList, Settings,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Button from '../components/ui/Button';
import IconButton from '../components/ui/IconButton';
import Sticker from '../components/ui/Sticker';
import Sheet from '../components/ui/Sheet';
import { COIN_EARN_HINT } from '../lib/coinRewards.ts';
import Tabs from '../components/ui/Tabs';
import Toggle from '../components/ui/Toggle';
import EmptyState from '../components/ui/EmptyState';
import { Textarea } from '../components/ui/Field';
import { PageSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/AuthContext';
import { calcOrder, formatEuro } from '../lib/merchPricing';
import type { StatusTone } from '../lib/rsvpStatus';
import { cn } from '../lib/utils';
import { teamKey } from '../lib/teamSelection';
import {
  EditProductSheet, NewProductSheet, NoPhoto, PhotoInput, PriceSheet, uploadMerchPhotos, MAX_PHOTOS,
  type AdminProduct,
} from '../components/merch/MerchAdmin';
import { ProductPhoto } from '../components/merch/ProductPhoto';
import ShopOrdersAdmin from '../components/merch/ShopOrdersAdmin';
import ShopSettingsAdmin from '../components/merch/ShopSettingsAdmin';
import type { PhotoView } from '../lib/merchPhoto';

interface Product {
  id: number;
  name: string;
  description: string | null;
  price_cents: number;
  image_url: string | null;
  images?: { id: number; url: string; view?: PhotoView }[];
  image_view?: PhotoView | null;
  sizes: string[];
  is_active?: boolean;
}
interface ShopData {
  products: Product[];
  coins: number;
  coin_rate: number;
  coin_max_percent: number;
  payment_hint: string;
}
interface CartLine { product_id: number; size: string | null; qty: number }
interface OrderItem { name_snapshot: string; size: string | null; qty: number; unit_price_cents: number }
interface Order {
  id: number;
  status: 'open' | 'ordered' | 'ready' | 'picked_up' | 'cancelled';
  subtotal_cents: number;
  coins_used: number;
  discount_cents: number;
  total_cents: number;
  paid: boolean;
  created_at: string;
  note: string | null;
  pickup_event_id: number | null;
  pickup_event_title: string | null;
  pickup_event_date: string | null;
  items: OrderItem[];
}

interface CoinTx { id: number; amount: number; kind: string; note: string | null; refItemName: string | null; balanceAfter: number; createdAt: string }
const TX_LABEL: Record<string, string> = {
  earn_login: 'Täglicher Bonus',
  earn_checkin: 'Check-in bei einer Aktion',
  spend_merch: 'Club-Hub Bestellung',
  refund_merch: 'Storno Club-Hub',
};

const CART_KEY = 'jt-merch-cart-v1';
const MAX_QTY = 20;

const ORDER_STATUS: Record<Order['status'], { label: string; tone: StatusTone; icon: typeof Check; hint: string }> = {
  open: { label: 'Gesammelt', tone: 'neutral', icon: Hourglass, hint: 'Wird mit der nächsten Sammelbestellung gedruckt.' },
  ordered: { label: 'Bestellt', tone: 'info', icon: Truck, hint: 'Ist bei der Druckerei. Wir sagen Bescheid, sobald die Ware da ist.' },
  ready: { label: 'Abholbereit', tone: 'accent', icon: MapPin, hint: '' },
  picked_up: { label: 'Abgeholt', tone: 'success', icon: Check, hint: '' },
  cancelled: { label: 'Storniert', tone: 'danger', icon: X, hint: 'Eingesetzte Coins wurden zurückgebucht.' },
};

function readCart(): CartLine[] {
  try {
    const raw = localStorage.getItem(teamKey(CART_KEY));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function writeCart(lines: CartLine[]) {
  try { localStorage.setItem(teamKey(CART_KEY), JSON.stringify(lines)); } catch { /* privater Modus */ }
}
const fmtDate = (iso: string | null, pattern: string) => {
  if (!iso) return '';
  try { return format(parseISO(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z'), pattern, { locale: de }); } catch { return ''; }
};

function ProductImage({ product, className }: { product: Product; className?: string }) {
  return product.image_url ? (
    <ProductPhoto src={product.image_url} view={product.image_view} imgClassName={className} />
  ) : (
    <NoPhoto className={className} />
  );
}

/** Fotos zum Durchwischen (scroll-snap) mit Punkten als Buttons. */
function Gallery({ product }: { product: Product }) {
  const images: { id: number; url: string; view?: PhotoView | null }[] = product.images?.length
    ? product.images
    : product.image_url ? [{ id: 0, url: product.image_url, view: product.image_view }] : [];
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(0); ref.current?.scrollTo({ left: 0 }); }, [product.id]);

  if (images.length === 0) {
    return <div className="mx-auto aspect-square w-full max-w-[min(100%,34dvh)] overflow-hidden rounded-lg"><NoPhoto /></div>;
  }
  const go = (i: number) => {
    const el = ref.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };
  return (
    <div className="mx-auto w-full max-w-[min(100%,34dvh)]">
      <div
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className="flex aspect-square w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden rounded-lg bg-surface-elevated [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label={`Fotos von ${product.name}`}
        role="region"
        tabIndex={0}
      >
        {images.map((img, i) => (
          <span key={img.id} className="h-full w-full shrink-0 snap-center">
            <ProductPhoto src={img.url} view={img.view} alt={`${product.name}, Foto ${i + 1} von ${images.length}`} loading={i === 0 ? 'eager' : 'lazy'} />
          </span>
        ))}
      </div>
      {images.length > 1 && (
        <div className="mt-1 flex justify-center">
          {images.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => go(i)}
              aria-label={`Foto ${i + 1} von ${images.length}`}
              aria-current={i === index}
              className="flex h-11 w-11 items-center justify-center"
            >
              <span className={cn('h-2.5 w-2.5 rounded-full transition-colors', i === index ? 'bg-accent' : 'bg-border-strong')} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function QtyStepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <IconButton icon={Minus} label="Eins weniger" variant="secondary" disabled={value <= 1} onClick={() => onChange(value - 1)} />
      <span className="bc-number w-8 text-center text-lg text-text" aria-live="polite">{value}</span>
      <IconButton icon={Plus} label="Eins mehr" variant="secondary" disabled={value >= MAX_QTY} onClick={() => onChange(value + 1)} />
    </div>
  );
}

export default function ShopPage() {
  const { refetch, isAdmin } = useAuth();
  const [data, setData] = useState<ShopData | null>(null);
  // Admins: alle Artikel inkl. ausgeblendeter, direkt im Shop bearbeitbar
  const [adminProducts, setAdminProducts] = useState<AdminProduct[] | null>(null);
  const [priceFor, setPriceFor] = useState<AdminProduct | null>(null);
  const [editFor, setEditFor] = useState<AdminProduct | null>(null);
  const [newFiles, setNewFiles] = useState<File[] | null>(null);
  const [photoTarget, setPhotoTarget] = useState<AdminProduct | null>(null);
  const newPhotoRef = useRef<HTMLInputElement>(null);
  const cardPhotoRef = useRef<HTMLInputElement>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  // Reiter: Artikel + Meine Bestellungen für alle; Admins zusätzlich
  // Bestellungen (aller Mitglieder) und Coins & Bezahlung. ?tab= öffnet direkt.
  type ShopTab = 'artikel' | 'meine' | 'bestellungen' | 'einstellungen';
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTabState] = useState<ShopTab>(() => {
    const t = searchParams.get('tab');
    return t === 'meine' || t === 'bestellungen' || t === 'einstellungen' ? t : 'artikel';
  });
  const setTab = (next: ShopTab) => {
    setTabState(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'artikel') params.delete('tab'); else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };
  const [adminOpenCount, setAdminOpenCount] = useState(0);
  const [cart, setCart] = useState<CartLine[]>(() => readCart());

  const [detail, setDetail] = useState<Product | null>(null);
  const [detailSize, setDetailSize] = useState<string | null>(null);
  const [detailQty, setDetailQty] = useState(1);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [useCoins, setUseCoins] = useState(false);
  const [coinsWanted, setCoinsWanted] = useState(0);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<CoinTx[] | null>(null);

  const openHistory = async () => {
    setHistoryOpen(true);
    setHistory(null);
    try {
      const res = await fetch('/api/public/shop/transactions?range=all&limit=100', { credentials: 'include' });
      const d = res.ok ? await res.json() : { transactions: [] };
      setHistory(d.transactions ?? []);
    } catch {
      setHistory([]);
    }
  };

  const load = useCallback(async () => {
    try {
      const [shopRes, ordersRes] = await Promise.all([
        fetch('/api/public/merch', { credentials: 'include' }),
        fetch('/api/public/merch/orders', { credentials: 'include' }),
      ]);
      if (shopRes.ok) setData(await shopRes.json());
      if (ordersRes.ok) setOrders(await ordersRes.json());
      if (isAdmin) {
        const adminRes = await fetch('/api/admin/merch/products', { credentials: 'include' });
        if (adminRes.ok) setAdminProducts(await adminRes.json());
      }
    } catch {
      toast.error('Shop konnte nicht geladen werden');
    }
  }, [isAdmin]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { writeCart(cart); }, [cart]);

  const shownProducts: Product[] = isAdmin && adminProducts ? adminProducts : (data?.products ?? []);
  const productById = useMemo(() => new Map((data?.products ?? []).map((p) => [p.id, p])), [data]);
  // Warenkorb gegen das aktuelle Sortiment abgleichen (deaktivierte Artikel/Größen fliegen raus)
  const validCart = useMemo(
    () => cart.filter((l) => {
      const p = productById.get(l.product_id);
      if (!p) return false;
      return p.sizes.length === 0 ? !l.size : !!l.size && p.sizes.includes(l.size);
    }),
    [cart, productById],
  );
  const pricedLines = validCart.map((l) => ({ ...l, product: productById.get(l.product_id)!, unit_price_cents: productById.get(l.product_id)!.price_cents }));
  const cartCount = validCart.reduce((n, l) => n + l.qty, 0);
  const calc = calcOrder(pricedLines, useCoins ? coinsWanted : 0, data?.coins ?? 0, data?.coin_rate ?? 100, data?.coin_max_percent ?? 0);
  const maxCoins = calcOrder(pricedLines, Number.MAX_SAFE_INTEGER, data?.coins ?? 0, data?.coin_rate ?? 100, data?.coin_max_percent ?? 0).max_coins;
  const coinValue = (coins: number) => Math.floor((coins * 100) / (data?.coin_rate || 100));

  const openDetail = (p: Product) => {
    setDetail(p);
    setDetailSize(p.sizes.length === 1 ? p.sizes[0] : null);
    setDetailQty(1);
  };

  const addToCart = () => {
    if (!detail) return;
    if (detail.sizes.length > 0 && !detailSize) {
      toast.error('Bitte eine Größe wählen');
      return;
    }
    const size = detail.sizes.length > 0 ? detailSize : null;
    setCart((current) => {
      const rest = current.filter((l) => !(l.product_id === detail.id && l.size === size));
      const existing = current.find((l) => l.product_id === detail.id && l.size === size);
      return [...rest, { product_id: detail.id, size, qty: Math.min(MAX_QTY, (existing?.qty ?? 0) + detailQty) }];
    });
    toast.success(`${detail.name}${size ? ` (${size})` : ''} im Warenkorb`);
    setDetail(null);
  };

  const updateLine = (line: CartLine, qty: number) => {
    setCart((current) => current
      .map((l) => (l.product_id === line.product_id && l.size === line.size ? { ...l, qty } : l))
      .filter((l) => l.qty > 0));
  };

  const openCheckout = () => {
    setUseCoins(false);
    setCoinsWanted(maxCoins);
    setCheckoutOpen(true);
  };

  const submitOrder = async () => {
    if (validCart.length === 0) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/merch/orders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: validCart.map((l) => ({ product_id: l.product_id, size: l.size, qty: l.qty })),
          coins: useCoins ? calc.coins_used : 0,
          note: note.trim() || null,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error);
      toast.success(`Bestellung #${result.order_id} aufgegeben – zu zahlen bei Abholung: ${formatEuro(result.total_cents)}`, { duration: 6000 });
      setCart([]);
      setNote('');
      setCheckoutOpen(false);
      setTab('meine');
      await load();
      refetch?.();
    } catch (e: any) {
      toast.error(e?.message || 'Bestellung fehlgeschlagen');
    } finally {
      setSubmitting(false);
    }
  };

  if (!data) {
    return <div className="mx-auto max-w-2xl"><PageSkeleton /></div>;
  }

  const activeOrders = orders.filter((o) => o.status !== 'picked_up' && o.status !== 'cancelled').length;

  return (
    <div className={cn('mx-auto max-w-2xl', cartCount > 0 && 'pb-20')}>
      <PageHeader
        eyebrow="Club-Hub"
        title="Shop"
        subtitle="Echte Artikel – gesammelt bestellt, abgeholt bei den Terminen."
      />

      <Panel padding="sm" className="mt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Coins className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-text-muted">
            <span className="bc-number text-base text-text">{data.coins}</span> Coins
            {data.coin_max_percent > 0 && <> · im Wert von <strong className="text-text">{formatEuro(coinValue(data.coins))}</strong>, einsetzbar für bis zu {data.coin_max_percent} % einer Bestellung</>}
          </p>
          <Button size="sm" variant="ghost" icon={History} onClick={openHistory} aria-label="Coin-Verlauf anzeigen">Verlauf</Button>
        </div>
      </Panel>

      <div className="sticky top-[var(--app-header-h)] z-30 -mx-[var(--page-gutter)] mt-2 bg-surface/95 px-[var(--page-gutter)] backdrop-blur-md">
        <Tabs
          label="Shop-Bereiche"
          idPrefix="shop"
          swipeable
          fill
          value={tab}
          onChange={(v) => setTab(v as ShopTab)}
          items={[
            { id: 'artikel', label: 'Artikel', icon: ShoppingBag },
            { id: 'meine', label: isAdmin ? 'Meine' : 'Meine Bestellungen', icon: Package, count: activeOrders || undefined },
            ...(isAdmin
              ? [
                  { id: 'bestellungen', label: 'Bestellungen', icon: ClipboardList, count: adminOpenCount || undefined },
                  { id: 'einstellungen', label: 'Coins', icon: Settings },
                ]
              : []),
          ]}
        />
      </div>

      <div role="tabpanel" id={`shop-panel-${tab}`} aria-labelledby={`shop-tab-${tab}`} className="pt-4">
        {tab === 'artikel' && (
          shownProducts.length === 0 && !isAdmin ? (
            <Panel>
              <EmptyState icon={Package} title="Noch keine Artikel" hint="Die Verwaltung stellt bald Sticker, Anstecker und Shirts ein." />
            </Panel>
          ) : (
            <>
              {isAdmin && (
                <p className="mb-3 flex items-start gap-2 text-sm text-text-dim">
                  <Pencil className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  Admin: Foto über das Kamera-Symbol, Preis antippen zum Ändern, Artikel antippen für alles Weitere.
                </p>
              )}
              <ul className="grid grid-cols-2 gap-3">
                {shownProducts.map((p) => {
                  const hidden = p.is_active === false;
                  const admin = isAdmin ? (p as AdminProduct) : null;
                  return (
                    <li key={p.id} className={cn('bc-panel relative flex flex-col overflow-hidden', hidden && 'opacity-60')}>
                      <button
                        type="button"
                        onClick={() => openDetail(p)}
                        className="group flex flex-1 flex-col text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                      >
                        <span className="block aspect-square w-full overflow-hidden bg-surface-elevated">
                          <ProductImage product={p} className="transition-transform group-hover:scale-[1.02]" />
                        </span>
                        <span className="flex flex-1 flex-col gap-1 p-3 pb-1">
                          <span className="line-clamp-2 font-display text-[0.9375rem] font-bold leading-snug text-text">{p.name}</span>
                          {!admin && (
                            <span className="mt-auto flex items-center justify-between gap-2 pb-2">
                              <span className="bc-number text-lg text-accent">{formatEuro(p.price_cents)}</span>
                              {p.sizes.length > 0 && <span className="text-xs text-text-dim">{p.sizes.length} Größen</span>}
                            </span>
                          )}
                        </span>
                      </button>
                      {admin && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPriceFor(admin)}
                            aria-label={`Preis von ${p.name} ändern, aktuell ${formatEuro(p.price_cents)}`}
                            className="mx-2 mb-2 flex min-h-11 items-center justify-between gap-2 rounded-md border border-border-strong bg-surface-elevated px-3 hover:border-accent"
                          >
                            <span className="bc-number text-lg text-accent">{formatEuro(p.price_cents)}</span>
                            <Pencil className="h-4 w-4 text-text-dim" aria-hidden="true" />
                          </button>
                          {(admin.images?.length ?? 0) < MAX_PHOTOS && (
                            <IconButton
                              icon={Camera}
                              label={`Foto hinzufügen für ${p.name}`}
                              variant="secondary"
                              className="absolute right-2 top-2 bg-surface/90 backdrop-blur"
                              onClick={() => { setPhotoTarget(admin); cardPhotoRef.current?.click(); }}
                            />
                          )}
                          {hidden && <Sticker className="absolute left-2 top-2" icon={EyeOff}>Ausgeblendet</Sticker>}
                        </>
                      )}
                    </li>
                  );
                })}
                {isAdmin && (
                  <li>
                    <button
                      type="button"
                      onClick={() => newPhotoRef.current?.click()}
                      className="flex h-full min-h-56 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border-strong p-4 text-center text-text-muted transition-colors hover:border-accent hover:text-text"
                    >
                      <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-accent text-accent-foreground"><Plus className="h-7 w-7" aria-hidden="true" /></span>
                      <span className="font-display text-sm font-bold uppercase tracking-[0.06em]">{shownProducts.length === 0 ? 'Ersten Artikel anlegen' : 'Artikel'}</span>
                      <span className="text-sm text-text-dim">Foto aufnehmen oder auswählen</span>
                    </button>
                  </li>
                )}
              </ul>
              {isAdmin && (
                <>
                  <PhotoInput inputRef={newPhotoRef} onFiles={(f) => setNewFiles(f)} label="Fotos für neuen Artikel auswählen" />
                  <PhotoInput
                    inputRef={cardPhotoRef}
                    onFiles={async (f) => {
                      if (!photoTarget) return;
                      const free = MAX_PHOTOS - (photoTarget.images?.length ?? 0);
                      await uploadMerchPhotos(photoTarget.id, f.slice(0, Math.max(0, free)));
                      setPhotoTarget(null);
                      load();
                    }}
                    label="Foto für den Artikel auswählen"
                  />
                </>
              )}
            </>
          )
        )}

        {isAdmin && tab === 'bestellungen' && <ShopOrdersAdmin onOpenCount={setAdminOpenCount} />}
        {isAdmin && tab === 'einstellungen' && <ShopSettingsAdmin />}

        {tab === 'meine' && (
          orders.length === 0 ? (
            <Panel>
              <EmptyState
                icon={ShoppingBag}
                title="Noch keine Bestellungen"
                hint="Leg Artikel in den Warenkorb und bestell verbindlich – bezahlt wird bei der Abholung."
                action={<Button size="sm" variant="secondary" onClick={() => setTab('artikel')}>Zu den Artikeln</Button>}
              />
            </Panel>
          ) : (
            <ul className="space-y-3">
              {orders.map((o) => {
                const st = ORDER_STATUS[o.status];
                return (
                  <li key={o.id}>
                    <Panel
                      as="article"
                      label={`Bestellung #${o.id} · ${fmtDate(o.created_at, 'dd.MM.yyyy')}`}
                      action={<Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>}
                    >
                      <ul className="divide-y divide-border">
                        {o.items.map((it, i) => (
                          <li key={i} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0">
                            <span className="min-w-0 text-text">
                              {it.qty} × {it.name_snapshot}{it.size && <span className="text-text-dim"> · {it.size}</span>}
                            </span>
                            <span className="shrink-0 tabular-nums text-text-muted">{formatEuro(it.unit_price_cents * it.qty)}</span>
                          </li>
                        ))}
                      </ul>
                      <dl className="mt-2 space-y-1 border-t border-border pt-2 text-sm">
                        {o.coins_used > 0 && (
                          <div className="flex justify-between gap-3 text-text-muted">
                            <dt>{o.coins_used} Coins eingesetzt</dt>
                            <dd className="tabular-nums">−{formatEuro(o.discount_cents)}</dd>
                          </div>
                        )}
                        <div className="flex justify-between gap-3 font-semibold text-text">
                          <dt>{o.status === 'cancelled' ? 'Betrag' : o.paid || o.total_cents === 0 ? 'Bezahlt' : 'Zu zahlen bei Abholung'}</dt>
                          <dd className="tabular-nums">{formatEuro(o.total_cents)}</dd>
                        </div>
                      </dl>
                      {o.status === 'ready' && o.pickup_event_id ? (
                        <Link
                          to={`/events/${o.pickup_event_id}`}
                          className="mt-3 flex min-h-11 items-center gap-2 rounded-md border border-accent/40 bg-accent-muted px-3 py-2 text-sm text-text hover:border-accent"
                        >
                          <MapPin className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            Abholung bei <strong>{o.pickup_event_title}</strong>
                            {o.pickup_event_date && <> am {fmtDate(o.pickup_event_date, 'EEEE, dd.MM.')}</>}
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-text-dim" aria-hidden="true" />
                        </Link>
                      ) : st.hint ? (
                        <p className="mt-2 text-sm text-text-dim">{st.hint}</p>
                      ) : null}
                    </Panel>
                  </li>
                );
              })}
            </ul>
          )
        )}
      </div>

      {/* Warenkorb-Leiste über dem Dock */}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-[var(--app-dock-h)] z-40 border-t border-border bg-surface/95 px-[var(--page-gutter)] py-2 backdrop-blur-md lg:bottom-0">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-text-muted">
              <strong className="text-text">{cartCount} {cartCount === 1 ? 'Artikel' : 'Artikel'}</strong> · {formatEuro(calcOrder(pricedLines, 0, 0, 1, 0).subtotal_cents)}
            </p>
            <Button icon={ShoppingBag} onClick={openCheckout}>Zum Warenkorb</Button>
          </div>
        </div>
      )}

      {isAdmin && (
        <>
          <PriceSheet product={priceFor} onClose={() => setPriceFor(null)} onSaved={load} />
          <NewProductSheet files={newFiles} onClose={() => setNewFiles(null)} onCreated={load} />
          <EditProductSheet product={editFor} onClose={() => setEditFor(null)} onChanged={load} />
        </>
      )}

      {/* Coin-Verlauf */}
      <Sheet isOpen={historyOpen} onClose={() => setHistoryOpen(false)} title="Coin-Verlauf" desktopCenter>
        <p className="text-sm text-text-dim">{COIN_EARN_HINT}</p>
        {history === null ? (
          <p className="py-6 text-center text-sm text-text-dim">Lädt …</p>
        ) : history.length === 0 ? (
          <EmptyState compact icon={History} title="Noch keine Buchungen" />
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {history.map((tx) => (
              <li key={tx.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-text">{tx.note || TX_LABEL[tx.kind] || tx.refItemName || 'Buchung'}</p>
                  <p className="text-sm text-text-dim">{new Date(tx.createdAt.includes('T') ? tx.createdAt : tx.createdAt.replace(' ', 'T') + 'Z').toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · Stand {tx.balanceAfter}</p>
                </div>
                <span className={cn('bc-number shrink-0 text-base', tx.amount >= 0 ? 'text-success' : 'text-danger')}>
                  {tx.amount >= 0 ? '+' : '−'}{Math.abs(tx.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Sheet>

      {/* Artikel-Details */}
      <Sheet isOpen={!!detail} onClose={() => setDetail(null)} title={detail?.name} desktopCenter>
        {detail && (
          <div className="space-y-4">
            {isAdmin && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" icon={Pencil} onClick={() => { const a = detail as AdminProduct; setDetail(null); setEditFor(a); }}>Bearbeiten</Button>
                <Button variant="secondary" icon={Euro} onClick={() => { const a = detail as AdminProduct; setDetail(null); setPriceFor(a); }}>Preis ändern</Button>
              </div>
            )}
            <Gallery product={detail} />
            <p className="bc-number text-2xl text-accent">{formatEuro(detail.price_cents)}</p>
            {detail.description && <p className="whitespace-pre-line text-[0.9375rem] leading-relaxed text-text-muted">{detail.description}</p>}
            {detail.sizes.length > 0 && (
              <fieldset>
                <legend className="bc-label bc-label--plain mb-2">Größe</legend>
                <div className="flex flex-wrap gap-2">
                  {detail.sizes.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={detailSize === s}
                      onClick={() => setDetailSize(s)}
                      className={cn(
                        'min-h-11 min-w-12 rounded-md border px-3 font-display text-sm font-bold transition-colors',
                        detailSize === s
                          ? 'border-accent bg-accent text-accent-foreground'
                          : 'border-border-strong bg-surface-elevated text-text hover:border-text-dim',
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="bc-label bc-label--plain">Anzahl</span>
              <QtyStepper value={detailQty} onChange={setDetailQty} label="Anzahl" />
            </div>
            {detail.is_active === false ? (
              <p className="text-sm text-text-dim">Dieser Artikel ist ausgeblendet und kann nicht bestellt werden.</p>
            ) : (
              <Button block size="lg" icon={ShoppingBag} onClick={addToCart}>
                In den Warenkorb · {formatEuro(detail.price_cents * detailQty)}
              </Button>
            )}
          </div>
        )}
      </Sheet>

      {/* Warenkorb & Bestellen */}
      <Sheet isOpen={checkoutOpen} onClose={() => setCheckoutOpen(false)} title="Warenkorb" desktopCenter lockClose={submitting}>
        {validCart.length === 0 ? (
          <EmptyState compact icon={ShoppingBag} title="Der Warenkorb ist leer" />
        ) : (
          <div className="space-y-4">
            <ul className="divide-y divide-border">
              {pricedLines.map((l) => (
                <li key={`${l.product_id}-${l.size ?? ''}`} className="flex gap-3 py-3 first:pt-0">
                  <span className="h-16 w-16 shrink-0 overflow-hidden rounded-md bg-surface-elevated">
                    <ProductImage product={l.product} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-semibold text-text">{l.product.name}</p>
                        <p className="text-sm text-text-dim">{l.size ? `Größe ${l.size} · ` : ''}{formatEuro(l.unit_price_cents)} pro Stück</p>
                      </div>
                      <IconButton icon={Trash2} label={`${l.product.name} entfernen`} variant="ghost" className="-mr-2 -mt-2" onClick={() => updateLine(l, 0)} />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <QtyStepper value={l.qty} onChange={(n) => updateLine(l, n)} label={`Anzahl ${l.product.name}`} />
                      <span className="bc-number text-base text-text">{formatEuro(l.unit_price_cents * l.qty)}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {maxCoins > 0 && (
              <div className="space-y-3 border-t border-border pt-3">
                <Toggle
                  checked={useCoins}
                  onChange={setUseCoins}
                  label="Coins einsetzen"
                  description={`Du hast ${data.coins} Coins · ${data.coin_rate} Coins = 1 € · max. ${data.coin_max_percent} %`}
                />
                {useCoins && (
                  <div>
                    <label htmlFor="shop-coins" className="flex justify-between text-sm text-text-muted">
                      <span>Einsetzen</span>
                      <span className="tabular-nums text-text">{calc.coins_used} Coins = −{formatEuro(calc.discount_cents)}</span>
                    </label>
                    <input
                      id="shop-coins"
                      type="range"
                      min={0}
                      max={maxCoins}
                      step={1}
                      value={Math.min(coinsWanted, maxCoins)}
                      onChange={(e) => setCoinsWanted(Number(e.target.value))}
                      className="mt-1 h-11 w-full accent-[var(--color-accent)]"
                    />
                  </div>
                )}
              </div>
            )}

            <dl className="space-y-1 border-t border-border pt-3 text-sm">
              <div className="flex justify-between text-text-muted"><dt>Summe</dt><dd className="tabular-nums">{formatEuro(calc.subtotal_cents)}</dd></div>
              {calc.discount_cents > 0 && (
                <div className="flex justify-between text-text-muted"><dt>Coin-Rabatt</dt><dd className="tabular-nums">−{formatEuro(calc.discount_cents)}</dd></div>
              )}
              <div className="flex justify-between font-display text-lg font-bold text-text"><dt>Zu zahlen bei Abholung</dt><dd className="tabular-nums">{formatEuro(calc.total_cents)}</dd></div>
            </dl>

            <Textarea id="shop-note" label="Anmerkung (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. „Hol ich beim Sommerlager ab“" />

            <Panel tone="raised" padding="sm">
              <ul className="space-y-1.5 text-sm text-text-muted">
                <li className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />Abholung bei einer Aktion – wir sagen Bescheid, sobald die Ware da ist.</li>
                {data.payment_hint && <li className="flex gap-2"><Coins className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />{data.payment_hint}</li>}
                <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />Die Bestellung ist verbindlich. Änderungen nur über die Verwaltung.</li>
              </ul>
            </Panel>

            <Button block size="lg" loading={submitting} onClick={submitOrder}>
              Verbindlich bestellen · {formatEuro(calc.total_cents)}
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
