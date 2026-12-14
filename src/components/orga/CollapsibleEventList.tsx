import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { ChevronRight } from 'lucide-react';
import Panel from '../ui/Panel';

/** Aufklappbare Kurzliste (Vergangen / Archiv) mit optionaler Aktion je Zeile. */
export default function CollapsibleEventList({
  title,
  events,
  meta,
  action,
}: {
  title: string;
  events: any[];
  meta?: (akt: any) => ReactNode;
  action?: (akt: any) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (events.length === 0) return null;
  return (
    <Panel padding="none">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-2 px-4 font-display text-xs font-bold uppercase tracking-[0.08em] text-text-muted hover:text-text"
      >
        <span>{title} · {events.length}</span>
        <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul className="divide-y divide-border border-t border-border">
          {events.map((akt) => (
            <li key={akt.id} className={action ? 'flex items-center gap-2 pl-4 pr-2' : undefined}>
              <Link
                to={`/events/${akt.id}`}
                className={action ? 'flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2' : 'flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-surface-elevated'}
              >
                <span className="w-16 shrink-0 text-xs tabular-nums text-text-dim">{format(parseISO(akt.date), 'dd.MM.yy')}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-text-muted">{akt.title}</span>
                {meta && <span className="shrink-0 text-xs text-text-dim">{meta(akt)}</span>}
              </Link>
              {action?.(akt)}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
