import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Download, Truck, MapPin, Check, X, Hourglass, Ban, Wallet, Undo2 } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import Sticker from '../ui/Sticker';
import Sheet from '../ui/Sheet';
import EmptyState from '../ui/EmptyState';
import ActionMenu from '../ui/ActionMenu';
import ConfirmModal from '../ConfirmModal';
import { Select } from '../ui/Field';
import { PageSkeleton } from '../ui/Skeleton';
import { downloadCSV } from '../../lib/export';
import { formatEuro } from '../../lib/merchPricing';
import type { StatusTone } from '../../lib/rsvpStatus';

interface OrderItem { name_snapshot: string; size: string | null; qty: number; unit_price_cents: number }
interface Order {
  id: number; person_id: number; person_name: string; batch_id: number | null;
  status: 'open' | 'ordered' | 'ready' | 'picked_up' | 'cancelled';
  subtotal_cents: number; coins_used: number; discount_cents: number; total_cents: number;
  paid: boolean; note: string | null; created_at: string;
  pickup_event_id: number | null; pickup_event_title: string | null; items: OrderItem[];
}
interface Batch {
  id: number; created_at: string; closed_at: string | null; pickup_event_id: number | null; ready_at: string | null;
  pickup_event_title: string | null; pickup_event_date: string | null; order_count: number; picked_up_count: number;
}
interface PrintList { rows: { name: string; size: string | null; qty: number }[]; orders: number; total_cents: number }
interface EventLite { id: number; title: string; date: string; is_archived?: number }

const STATUS: Record<Order['status'], { label: string; tone: StatusTone; icon: typeof Check }> = {
  open: { label: 'Offen', tone: 'neutral', icon: Hourglass },
  ordered: { label: 'Bestellt', tone: 'info', icon: Truck },
  ready: { label: 'Abholbereit', tone: 'accent', icon: MapPin },
  picked_up: { label: 'Abgeholt', tone: 'success', icon: Check },
  cancelled: { label: 'Storniert', tone: 'danger', icon: X },
};

const fmt = (iso: string | null, pattern: string) => {
  if (!iso) return '';
  try { return format(parseISO(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z'), pattern, { locale: de }); } catch { return ''; }
};

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || 'Fehler');
  return data as T;
}
const jsonInit = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

/**
 * Shop → Reiter „Bestellungen“ (nur Admins): offene Bestellungen mit
 * Druckliste, Sammelbestellungen („Ware ist da“) und alle Bestellungen.
 */
export default function ShopOrdersAdmin({ onOpenCount }: { onOpenCount?: (n: number) => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [printList, setPrintList] = useState<PrintList | null>(null);
  const [events, setEvents] = useState<EventLite[]>([]);
  const [statusFilter, setStatusFilter] = useState<'active' | Order['status'] | 'all'>('active');

  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readyBatch, setReadyBatch] = useState<Batch | null>(null);
  const [readyEventId, setReadyEventId] = useState('');
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, b, pl, ev] = await Promise.all([
        api<Order[]>('/api/admin/merch/orders'),
        api<Batch[]>('/api/admin/merch/batches'),
        api<PrintList>('/api/admin/merch/print-list'),
        api<EventLite[]>('/api/admin/events').catch(() => []),
      ]);
      setOrders(o); setBatches(b); setPrintList(pl); setEvents(ev);
    } catch (e: any) {
      toast.error(e?.message || 'Bestellungen konnten nicht geladen werden');
      setOrders((cur) => cur ?? []);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const upcomingEvents = useMemo(() => {
    const since = Date.now() - 24 * 3600 * 1000;
    return events
      .filter((e) => !e.is_archived && new Date(e.date).getTime() >= since)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [events]);

  const allOrders = orders ?? [];
  const openCount = allOrders.filter((o) => o.status === 'open').length;
  useEffect(() => { if (orders) onOpenCount?.(openCount); }, [orders, openCount, onOpenCount]);

  const visibleOrders = allOrders.filter((o) =>
    statusFilter === 'all' ? true
      : statusFilter === 'active' ? o.status !== 'picked_up' && o.status !== 'cancelled'
        : o.status === statusFilter);

  // ── Aktionen Bestellungen ────────────────────────────────────────
  const closeBatch = async () => {
    setBusy(true);
    try {
      const r = await api('/api/admin/merch/batches', jsonInit('POST', {}));
      toast.success(`Sammelbestellung abgeschlossen – ${r.count} Bestellungen auf „Bestellt“`);
      setConfirmClose(false);
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const markReady = async () => {
    if (!readyBatch || !readyEventId) return;
    setBusy(true);
    try {
      const r = await api(`/api/admin/merch/batches/${readyBatch.id}/ready`, jsonInit('POST', { pickup_event_id: Number(readyEventId) }));
      toast.success(`${r.notified} ${r.notified === 1 ? 'Person' : 'Personen'} benachrichtigt`);
      setReadyBatch(null);
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const patchOrder = async (o: Order, body: Record<string, unknown>, msg: string) => {
    try {
      await api(`/api/admin/merch/orders/${o.id}`, jsonInit('PUT', body));
      toast.success(msg);
      await load();
    } catch (e: any) { toast.error(e.message); }
  };

  const doCancel = async () => {
    if (!cancelOrder) return;
    setBusy(true);
    try {
      const r = await api(`/api/admin/merch/orders/${cancelOrder.id}/cancel`, jsonInit('POST', {}));
      toast.success(r.refunded_coins > 0 ? `Storniert – ${r.refunded_coins} Coins zurückgebucht` : 'Storniert');
      setCancelOrder(null);
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const exportPrintList = () => {
    if (!printList || printList.rows.length === 0) return;
    downloadCSV(printList.rows.map((r) => ({ Artikel: r.name, Größe: r.size ?? '-', Anzahl: r.qty })), 'jt-shop-druckliste');
  };

  if (!orders) return <PageSkeleton />;

  const unpaidReady = allOrders.filter((o) => (o.status === 'ready' || o.status === 'picked_up') && !o.paid && o.total_cents > 0).length;

  return (
    <div className="space-y-4">
      <Panel
        label="Offene Bestellungen"
        action={<Sticker tone={openCount > 0 ? 'accent' : 'neutral'}>{openCount} offen</Sticker>}
      >
        {printList && printList.rows.length > 0 ? (
          <>
            <p className="text-sm text-text-muted">Druckliste – Summe je Artikel und Größe:</p>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {printList.rows.map((r, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 text-text">{r.name}{r.size && <span className="text-text-dim"> · {r.size}</span>}</span>
                  <span className="bc-number shrink-0 text-base text-text">{r.qty}×</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-text-dim">
              {printList.orders} {printList.orders === 1 ? 'Bestellung' : 'Bestellungen'} · offen zu kassieren {formatEuro(printList.total_cents)}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              <Button variant="secondary" icon={Download} onClick={exportPrintList}>Druckliste (CSV)</Button>
              <Button icon={Truck} onClick={() => setConfirmClose(true)}>Sammelbestellung abschließen</Button>
            </div>
          </>
        ) : (
          <EmptyState compact icon={Hourglass} title="Keine offenen Bestellungen" hint="Neue Bestellungen sammeln sich hier bis zur nächsten Sammelbestellung." />
        )}
      </Panel>

      {batches.length > 0 && (
        <Panel label="Sammelbestellungen">
          <ul className="divide-y divide-border">
            {batches.map((b) => (
              <li key={b.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text">#{b.id} · abgeschlossen am {fmt(b.closed_at ?? b.created_at, 'dd.MM.yyyy')}</p>
                  <p className="text-sm text-text-dim">
                    {b.order_count} {b.order_count === 1 ? 'Bestellung' : 'Bestellungen'}
                    {b.pickup_event_id
                      ? <> · Ausgabe bei <Link to={`/events/${b.pickup_event_id}`} className="text-text underline decoration-text-dim underline-offset-2 hover:decoration-text">{b.pickup_event_title}</Link> ({fmt(b.pickup_event_date, 'dd.MM.')}) · {b.picked_up_count}/{b.order_count} abgeholt</>
                      : <> · bei der Druckerei</>}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={b.pickup_event_id ? 'secondary' : 'primary'}
                  icon={MapPin}
                  onClick={() => { setReadyBatch(b); setReadyEventId(b.pickup_event_id ? String(b.pickup_event_id) : ''); }}
                >
                  {b.pickup_event_id ? 'Ausgabe ändern' : 'Ware ist da'}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel
        label="Alle Bestellungen"
        action={unpaidReady > 0 ? <Sticker tone="warning" icon={Wallet}>{unpaidReady} unbezahlt</Sticker> : undefined}
      >
        <Select
          id="ashop-filter"
          label="Anzeigen"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
        >
          <option value="active">Laufend (ohne Abgeholt/Storniert)</option>
          <option value="open">Offen</option>
          <option value="ordered">Bestellt</option>
          <option value="ready">Abholbereit</option>
          <option value="picked_up">Abgeholt</option>
          <option value="cancelled">Storniert</option>
          <option value="all">Alle</option>
        </Select>
        {visibleOrders.length === 0 ? (
          <p className="py-4 text-center text-sm text-text-dim">Keine Bestellungen in dieser Ansicht.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border border-t border-border">
            {visibleOrders.map((o) => <OrderRow key={o.id} order={o} onPatch={patchOrder} onCancel={setCancelOrder} />)}
          </ul>
        )}
      </Panel>

      {/* Ware ist da → Ausgabe-Aktion */}
      <Sheet isOpen={!!readyBatch} onClose={() => setReadyBatch(null)} title={`Sammelbestellung #${readyBatch?.id ?? ''}: Ausgabe`} desktopCenter lockClose={busy}>
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-text-muted">
            Wähle die Aktion, bei der die Artikel ausgegeben werden. Alle Besteller bekommen eine Nachricht mit Ort, Datum und dem zu zahlenden Betrag.
          </p>
          <Select id="ashop-ready-event" label="Ausgabe bei" value={readyEventId} onChange={(e) => setReadyEventId(e.target.value)}>
            <option value="">Aktion auswählen …</option>
            {upcomingEvents.map((e) => (
              <option key={e.id} value={e.id}>{fmt(e.date, 'EE dd.MM.')} · {e.title}</option>
            ))}
          </Select>
          <Button block size="lg" icon={MapPin} loading={busy} disabled={!readyEventId} onClick={markReady}>Abholbereit melden</Button>
        </div>
      </Sheet>

      <ConfirmModal
        isOpen={confirmClose}
        title="Sammelbestellung abschließen?"
        message={`Alle ${openCount} offenen Bestellungen werden zusammengefasst und auf „Bestellt“ gesetzt. Neue Bestellungen sammeln sich danach für die nächste Runde.`}
        confirmLabel="Abschließen"
        tone="accent"
        pending={busy}
        onConfirm={closeBatch}
        onCancel={() => setConfirmClose(false)}
      />
      <ConfirmModal
        isOpen={!!cancelOrder}
        title={`Bestellung #${cancelOrder?.id ?? ''} stornieren?`}
        message={cancelOrder ? `Die Bestellung von ${cancelOrder.person_name} wird storniert${cancelOrder.coins_used > 0 ? ` und ${cancelOrder.coins_used} Coins werden zurückgebucht` : ''}. Die Person bekommt eine Nachricht.` : ''}
        confirmLabel="Stornieren"
        pending={busy}
        onConfirm={doCancel}
        onCancel={() => setCancelOrder(null)}
      />
    </div>
  );
}

function OrderRow({ order: o, onPatch, onCancel }: {
  order: Order;
  onPatch: (o: Order, body: Record<string, unknown>, msg: string) => void;
  onCancel: (o: Order) => void;
}) {
  const st = STATUS[o.status];
  const closed = o.status === 'cancelled';
  const items = [
    ...(closed ? [] : [
      o.paid
        ? { label: 'Als unbezahlt markieren', icon: Undo2, onClick: () => onPatch(o, { paid: false }, 'Als unbezahlt markiert') }
        : { label: 'Als bezahlt markieren', icon: Wallet, onClick: () => onPatch(o, { paid: true }, `#${o.id} bezahlt`) },
      o.status === 'picked_up'
        ? { label: 'Doch nicht abgeholt', icon: Undo2, onClick: () => onPatch(o, { picked_up: false }, 'Zurück auf abholbereit') }
        : { label: 'Als abgeholt markieren', icon: Check, onClick: () => onPatch(o, { picked_up: true }, `#${o.id} abgeholt`) },
    ]),
    ...(o.status !== 'picked_up' && !closed ? [{ label: 'Stornieren', icon: Ban, danger: true, onClick: () => onCancel(o) }] : []),
  ];
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-semibold text-text">{o.person_name}</span>
          <span className="text-text-dim">#{o.id} · {fmt(o.created_at, 'dd.MM.')}</span>
        </p>
        <p className="mt-0.5 text-sm text-text-muted">
          {o.items.map((it) => `${it.qty}× ${it.name_snapshot}${it.size ? ` (${it.size})` : ''}`).join(', ')}
        </p>
        {o.note && <p className="mt-0.5 text-sm italic text-text-dim">„{o.note}“</p>}
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>
          {!closed && o.total_cents > 0 && (
            <Sticker tone={o.paid ? 'success' : 'warning'} icon={Wallet}>{o.paid ? 'Bezahlt' : 'Offen'} {formatEuro(o.total_cents)}</Sticker>
          )}
          {o.coins_used > 0 && <Sticker>{o.coins_used} Coins</Sticker>}
        </div>
      </div>
      {items.length > 0 && <ActionMenu triggerLabel={`Aktionen für Bestellung #${o.id}`} align="end" items={items} />}
    </li>
  );
}
