import { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Check, Gavel } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import EmptyState from '../ui/EmptyState';
import { penaltyStatusLabel, sumOpenMoney } from '../../lib/penaltyCatalog.ts';
import { formatEuro } from '../../lib/merchPricing';
import PenaltyDetail from '../PenaltyDetail';
import type { Penalty } from '../../types';

const fmt = (value: string) => {
  try {
    const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
    return format(parseISO(iso), 'dd.MM.yyyy', { locale: de });
  } catch {
    return value;
  }
};

/**
 * „Meine Strafen“: offene zuerst, dann erledigte (aufgehobene nie).
 * Ohne Einträge unsichtbar – außer `showEmpty` (dann mit Leerzustand im
 * Reiter „Für mich“ der Satzung).
 */
export default function MyPenaltiesPanel({ showEmpty = false }: { showEmpty?: boolean }) {
  const [items, setItems] = useState<Penalty[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/public/my-penalties', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => { if (alive) setItems(Array.isArray(d) ? d : []); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);

  if (!items) return null;
  if (items.length === 0) {
    if (!showEmpty) return null;
    return (
      <Panel label="Meine Strafen">
        <EmptyState compact icon={Check} title="Keine Strafen" hint="Bei dir ist gerade nichts offen." />
      </Panel>
    );
  }
  const openCount = items.filter((p) => p.status === 'open').length;
  const openMoney = sumOpenMoney(items);

  return (
    <Panel
      tone={openCount > 0 ? 'warning' : 'default'}
      label="Meine Strafen"
      action={
        <Sticker tone={openCount > 0 ? 'warning' : 'neutral'}>
          {openCount} offen
        </Sticker>
      }
    >
      {openMoney.count > 0 && (
        <p className="mb-3 border-b border-border pb-3 text-sm text-text">
          <span className="bc-label bc-label--plain mr-1.5">Noch zu zahlen</span>
          <strong className="font-semibold tabular-nums">{formatEuro(openMoney.cents)}</strong>
        </p>
      )}
      <ul className="divide-y divide-border">
        {items.map((p) => {
          const open = p.status === 'open';
          return (
            <li key={p.id} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className={open ? 'text-sm font-semibold text-text' : 'text-sm text-text-dim'}>{p.title}</p>
                  <PenaltyDetail entry={p} className={open ? undefined : 'text-text-dim'} />
                  {p.note && <p className="text-sm text-text-muted">{p.note}</p>}
                  <p className="text-sm text-text-dim">
                    {fmt(p.created_at)}{p.event_title ? ` · ${p.event_title}` : ''}
                  </p>
                </div>
                <Sticker tone={open ? 'warning' : 'success'} icon={open ? Gavel : Check}>
                  {penaltyStatusLabel(p.status, p)}
                </Sticker>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
