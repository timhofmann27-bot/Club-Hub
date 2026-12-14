import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Wallet } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import { formatEuro } from '../../lib/merchPricing';
import { cn } from '../../lib/utils';

interface PickupOrder {
  id: number;
  person_name: string;
  status: 'ready' | 'picked_up';
  total_cents: number;
  paid: boolean;
  items: { name_snapshot: string; size: string | null; qty: number }[];
}

/**
 * Club-Hub: Abholliste einer Aktion – wer holt was ab, was ist noch zu
 * kassieren. Erscheint nur, wenn für diese Aktion Bestellungen bereitliegen.
 */
export default function MerchPickupsPanel({ eventId }: { eventId: number | string }) {
  const [orders, setOrders] = useState<PickupOrder[]>([]);

  const load = useCallback(() => {
    fetch(`/api/admin/merch/pickups?event_id=${eventId}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setOrders(Array.isArray(d) ? d : []))
      .catch(() => setOrders([]));
  }, [eventId]);
  useEffect(() => { load(); }, [load]);

  const patch = async (o: PickupOrder, body: { paid?: boolean; picked_up?: boolean }) => {
    // Optimistisch, bei Fehler zurück
    setOrders((cur) => cur.map((x) => (x.id === o.id ? {
      ...x,
      paid: body.paid ?? x.paid,
      status: body.picked_up === undefined ? x.status : body.picked_up ? 'picked_up' : 'ready',
    } : x)));
    const res = await fetch(`/api/admin/merch/orders/${o.id}`, {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      toast.error('Konnte nicht gespeichert werden');
      load();
    }
  };

  if (orders.length === 0) return null;
  const open = orders.filter((o) => o.status !== 'picked_up').length;
  const toCollect = orders.filter((o) => !o.paid).reduce((sum, o) => sum + o.total_cents, 0);

  return (
    <Panel
      label="Shop-Abholungen"
      action={<Sticker tone={open > 0 ? 'accent' : 'success'}>{open > 0 ? `${open} offen` : 'Alles abgeholt'}</Sticker>}
    >
      {toCollect > 0 && <p className="text-sm text-text-muted">Noch zu kassieren: <strong className="text-text">{formatEuro(toCollect)}</strong></p>}
      <ul className="mt-2 divide-y divide-border">
        {orders.map((o) => (
          <li key={o.id} className="py-3 first:pt-1 last:pb-0">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 text-sm font-semibold text-text">{o.person_name} <span className="font-normal text-text-dim">#{o.id}</span></p>
              <span className="bc-number shrink-0 text-base text-text">{formatEuro(o.total_cents)}</span>
            </div>
            <p className="mt-0.5 text-sm text-text-muted">
              {o.items.map((it) => `${it.qty}× ${it.name_snapshot}${it.size ? ` (${it.size})` : ''}`).join(', ')}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <ToggleChip on={o.paid || o.total_cents === 0} disabled={o.total_cents === 0} icon={Wallet} onLabel="Bezahlt" offLabel="Bezahlt?" onClick={() => patch(o, { paid: !o.paid })} />
              <ToggleChip on={o.status === 'picked_up'} icon={Check} onLabel="Abgeholt" offLabel="Abgeholt?" onClick={() => patch(o, { picked_up: o.status !== 'picked_up' })} />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function ToggleChip({ on, disabled, icon: Icon, onLabel, offLabel, onClick }: {
  on: boolean; disabled?: boolean; icon: typeof Check; onLabel: string; offLabel: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex min-h-11 items-center justify-center gap-2 rounded-md border px-3 font-display text-xs font-bold uppercase tracking-[0.06em] transition-colors disabled:cursor-default',
        on ? 'border-success/50 bg-success/15 text-success' : 'border-border-strong bg-surface-elevated text-text-muted hover:text-text',
      )}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      {on ? onLabel : offLabel}
    </button>
  );
}
