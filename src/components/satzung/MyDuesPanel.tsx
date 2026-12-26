import { useEffect, useState } from 'react';
import { Check, Wallet } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import EmptyState from '../ui/EmptyState';
import { formatEuro } from '../../lib/merchPricing';
import type { OwnDue } from '../../types';
import { formatDay } from './shared';

/**
 * „Meine Beiträge“ im Reiter „Für mich“: eigene offene und bezahlte Beiträge.
 * Erlassene Beiträge liefert der Server gar nicht erst.
 */
export default function MyDuesPanel() {
  const [items, setItems] = useState<OwnDue[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/public/my-dues', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => {
        if (alive) setItems(Array.isArray(d) ? d : []);
      })
      .catch(() => {
        if (alive) setItems([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (items === null) {
    return <p className="text-sm text-text-dim">Wird geladen …</p>;
  }

  const openItems = items.filter((i) => i.status === 'open');
  const openCents = openItems.reduce((sum, i) => sum + i.amount_cents, 0);

  return (
    <Panel
      tone={openItems.length > 0 ? 'warning' : 'default'}
      label="Meine Beiträge"
      action={
        <Sticker tone={openItems.length > 0 ? 'warning' : 'neutral'}>
          {openItems.length} offen
        </Sticker>
      }
    >
      {openItems.length > 0 && (
        <p className="mb-3 border-b border-border pb-3 text-sm text-text">
          <span className="bc-label bc-label--plain mr-1.5">Noch zu zahlen</span>
          <strong className="font-semibold tabular-nums">{formatEuro(openCents)}</strong>
        </p>
      )}
      {items.length === 0 ? (
        <EmptyState
          compact
          icon={Wallet}
          title="Keine Beiträge"
          hint="Für dich ist gerade nichts offen."
        />
      ) : (
        <ul className="divide-y divide-border">
          {items.map((due) => {
            const open = due.status === 'open';
            return (
              <li key={due.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className={open ? 'text-sm font-semibold text-text' : 'text-sm text-text-dim'}>{due.title}</p>
                    <p className="text-sm text-text-muted">
                      <strong className="font-semibold tabular-nums text-text">{formatEuro(due.amount_cents)}</strong>
                      {due.due_date ? ` · fällig am ${formatDay(due.due_date)}` : ''}
                    </p>
                  </div>
                  <Sticker tone={open ? 'warning' : 'success'} icon={open ? undefined : Check}>
                    {open ? 'Offen' : 'Bezahlt'}
                  </Sticker>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
