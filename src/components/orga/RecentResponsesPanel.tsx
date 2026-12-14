import { formatDistanceToNow, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import { rsvpMeta } from '../../lib/rsvpStatus';

/** Die fünf neuesten Rückmeldungen über alle Aktionen. */
export default function RecentResponsesPanel({ responses }: { responses: any[] }) {
  if (responses.length === 0) return null;
  return (
    <Panel label="Letzte Rückmeldungen">
      <ul className="divide-y divide-border">
        {responses.slice(0, 5).map((r, i) => {
          const st = rsvpMeta(r.status);
          return (
            <li key={i} className="py-2.5 first:pt-0 last:pb-0">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{r.person_name}</span>
                <Sticker tone={st.tone} icon={st.icon}>{st.label}</Sticker>
              </div>
              <p className="mt-0.5 flex min-w-0 gap-2 text-xs text-text-dim">
                <span className="truncate">{r.event_title}</span>
                <span className="ml-auto shrink-0">
                  {r.responded_at ? formatDistanceToNow(parseISO(r.responded_at), { addSuffix: true, locale: de }) : '—'}
                </span>
              </p>
              {r.comment && <p className="mt-1 text-sm text-text-muted">„{r.comment}“</p>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
