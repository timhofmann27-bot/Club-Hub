import { format, parseISO } from 'date-fns';
import { Calendar, CheckCircle2, MapPin, X } from 'lucide-react';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import Sticker from '../ui/Sticker';
import { eventTypeLabel, eventTypeTone } from '../../lib/eventTypeStyle';
import { typesetTitle } from '../../lib/utils';
import { useAsyncAction } from '../../hooks/useAsyncAction';

async function ensureOk(res: Response) {
  if (res.status === 401 || res.status === 403) throw new Error('Keine Admin-Berechtigung');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Fehler');
  }
}

/** Offene Aktions-Vorschläge der Mitglieder: freigeben (→ Aktion) oder ablehnen. */
export default function SuggestionsPanel({
  suggestions,
  onApproved,
  onRejected,
}: {
  suggestions: any[];
  onApproved: () => void;
  onRejected: () => void;
}) {
  const approve = useAsyncAction(
    async (id: number) => ensureOk(await fetch(`/api/admin/events/suggestions/${id}/approve`, { method: 'PUT' })),
    { successMessage: 'Vorschlag freigegeben – Aktion erstellt', onSuccess: onApproved },
  );
  const reject = useAsyncAction(
    async (id: number) => ensureOk(await fetch(`/api/admin/events/suggestions/${id}/reject`, { method: 'PUT' })),
    { successMessage: 'Vorschlag abgelehnt', onSuccess: onRejected },
  );

  const pending = suggestions.filter((s) => s.status === 'pending');
  if (pending.length === 0) return null;

  return (
    <Panel
      id="vorschlaege"
      label="Vorschläge"
      bar="accent"
      className="scroll-mt-24"
      action={<Sticker tone="accent">{pending.length}</Sticker>}
    >
      <ul className="divide-y divide-border">
        {pending.map((s) => (
          <li key={s.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <Sticker tone={eventTypeTone(s.type)}>{eventTypeLabel(s.type)}</Sticker>
              <span className="text-xs text-text-dim">von @{s.creator_name}</span>
            </div>
            <p className="mt-1.5 font-display text-[1.0625rem] font-bold leading-snug text-text">{typesetTitle(s.title)}</p>
            {s.description && <p className="mt-0.5 line-clamp-2 text-sm text-text-muted">{s.description}</p>}
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-text-dim">
              {s.proposed_date && <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5" aria-hidden="true" />{format(parseISO(s.proposed_date), 'dd.MM.yy HH:mm')}</span>}
              {s.location && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{s.location}</span>}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" icon={X} disabled={approve.pending} loading={reject.pending} onClick={() => reject.run(s.id)}>
                Ablehnen
              </Button>
              <Button variant="success" size="sm" icon={CheckCircle2} disabled={reject.pending} loading={approve.pending} onClick={() => approve.run(s.id)}>
                Freigeben
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
