import { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Check, Hourglass, Lightbulb, X } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import type { StatusTone } from '../../lib/rsvpStatus';

interface Suggestion {
  id: number;
  title: string;
  proposed_date: string | null;
  location: string | null;
  status: 'pending' | 'approved' | 'rejected' | string;
  created_at: string;
}

const STATUS: Record<string, { label: string; tone: StatusTone; icon: typeof Check }> = {
  pending: { label: 'In Prüfung', tone: 'warning', icon: Hourglass },
  approved: { label: 'Angenommen', tone: 'success', icon: Check },
  rejected: { label: 'Abgelehnt', tone: 'danger', icon: X },
};

const fmt = (iso: string | null) => {
  if (!iso) return null;
  try { return format(parseISO(iso), 'EE dd.MM.yy', { locale: de }); } catch { return null; }
};

/** Eigene Aktionsvorschläge mit Status – bisher sah man nach dem Absenden nichts mehr. */
export default function MySuggestionsPanel() {
  const [items, setItems] = useState<Suggestion[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/public/events/suggestions', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => { if (alive) setItems(Array.isArray(d) ? d : []); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);

  if (!items || items.length === 0) return null;

  return (
    <Panel
      label={<span className="flex items-center gap-1.5"><Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />Meine Vorschläge</span>}
      action={<span className="text-xs tabular-nums text-text-dim">{items.length}</span>}
    >
      <ul className="divide-y divide-border">
        {items.map((s) => {
          const st = STATUS[s.status] ?? STATUS.pending;
          const when = fmt(s.proposed_date);
          return (
            <li key={s.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-text">{s.title}</p>
                <p className="truncate text-sm text-text-dim">
                  {[when, s.location].filter(Boolean).join(' · ') || 'ohne Termin'}
                </p>
              </div>
              <Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
