import { useEffect, useState } from 'react';
import { Star, MessageSquare } from 'lucide-react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import Panel from '../ui/Panel';
import Scoreboard from '../ui/Scoreboard';
import EmptyState from '../ui/EmptyState';
import Avatar from '../Avatar';

interface Rating {
  id: number;
  stars: number;
  comment: string | null;
  created_at: string;
  person_id: number;
  name: string | null;
}

interface RatingsResponse {
  count: number;
  average: number | null;
  distribution: { stars: number; count: number }[];
  ratings: Rating[];
}

/**
 * Feedback einer vergangenen Aktion (Sterne + Kommentare der Teilnehmenden).
 * Verteilung als waagerechte Balken mit Zahl als Text (Muster StatsChart).
 */
export default function EventFeedbackPanel({ eventId, checkedInCount }: { eventId: number | string; checkedInCount: number }) {
  const [data, setData] = useState<RatingsResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/events/${eventId}/ratings`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [eventId]);

  if (failed) return null;
  if (!data) return <Panel label="Feedback"><p className="text-sm text-text-dim">Lädt …</p></Panel>;

  if (data.count === 0) {
    return (
      <Panel label="Feedback">
        <EmptyState
          compact
          icon={MessageSquare}
          title="Noch kein Feedback"
          hint="Wer eingecheckt war, kann die Aktion im Nachgang mit Sternen und Kommentar bewerten."
        />
      </Panel>
    );
  }

  const max = Math.max(1, ...data.distribution.map((d) => d.count));
  const comments = data.ratings.filter((r) => r.comment && r.comment.trim());

  return (
    <Panel label="Feedback">
      <Scoreboard
        items={[
          { label: 'Schnitt', value: data.average != null ? data.average.toLocaleString('de-DE') : '–', tone: 'accent', icon: Star, hint: 'von 5 Sternen' },
          { label: 'Bewertungen', value: data.count, icon: MessageSquare, hint: checkedInCount > 0 ? `von ${checkedInCount} vor Ort` : undefined },
        ]}
      />

      <ol className="mt-4 space-y-2" aria-label="Verteilung der Sterne">
        {[...data.distribution].reverse().map((d) => (
          <li key={d.stars} className="flex items-center gap-3 text-sm">
            <span className="w-16 shrink-0 tabular-nums text-text-muted">
              {d.stars} {d.stars === 1 ? 'Stern' : 'Sterne'}
            </span>
            <span className="h-3 flex-1 rounded-xs bg-surface-elevated" aria-hidden="true">
              <span
                className="block h-full rounded-xs bg-accent"
                style={{ width: d.count ? `${Math.max(4, (d.count / max) * 100)}%` : 0 }}
              />
            </span>
            <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-text">{d.count}</span>
          </li>
        ))}
      </ol>

      {comments.length > 0 && (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {comments.map((r) => (
            <li key={r.id} className="flex gap-3 py-3 last:pb-0">
              <Avatar name={r.name || 'Unbekannt'} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold text-text">{r.name || 'Unbekannt'}</span>
                  <span className="tabular-nums text-text-dim">
                    {r.stars} von 5 · {formatDistanceToNow(parseISO(r.created_at.replace(' ', 'T') + (r.created_at.includes('Z') ? '' : 'Z')), { addSuffix: true, locale: de })}
                  </span>
                </p>
                <p className="mt-1 whitespace-pre-line text-[0.9375rem] leading-relaxed text-text-muted">{r.comment}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
