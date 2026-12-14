import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { MapPin } from 'lucide-react';
import Panel from '../ui/Panel';
import Sticker from '../ui/Sticker';
import { cn } from '../../lib/utils';
import type { DatePoll } from '../../types';

interface DatePollsWidgetProps {
  polls: DatePoll[];
  onVote: (pollId: number, optionId: number, status: 'yes' | 'no') => void;
}

const CHOICES: Array<{ status: 'yes' | 'no'; label: string; active: string }> = [
  { status: 'yes', label: 'Ja', active: 'bg-success text-on-success border-transparent' },
  { status: 'no', label: 'Nein', active: 'bg-danger text-on-danger border-transparent' },
];

/** Terminabstimmungen: je Termin-Option eine Zeile mit Ja/Nein. */
export default function DatePollsWidget({ polls, onVote }: DatePollsWidgetProps) {
  const activePolls = polls.filter((p) => !p.is_closed);
  if (activePolls.length === 0) return null;

  return (
    <section aria-labelledby="date-polls-title" className="space-y-3">
      <h2 id="date-polls-title" className="font-display text-xl font-bold text-text">
        Terminabstimmungen
      </h2>
      {activePolls.map((poll) => (
        <Panel key={poll.id} label="Abstimmung">
          <h3 className="font-display text-[1.0625rem] font-bold leading-snug text-text">{poll.title}</h3>
          {poll.description && <p className="mt-0.5 text-sm text-text-dim">{poll.description}</p>}

          <ul className="mt-3 divide-y divide-border border-t border-border">
            {poll.options.map((opt) => (
              <li key={opt.id} className="py-3 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text">
                      {format(parseISO(opt.proposed_date), "EEEE, dd.MM.yyyy · HH:mm 'Uhr'", { locale: de })}
                    </p>
                    {opt.location && (
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-text-dim">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {opt.location}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Sticker tone="success">{opt.yes_count} Ja</Sticker>
                    {opt.maybe_count > 0 && <Sticker tone="warning">{opt.maybe_count} ?</Sticker>}
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="Deine Stimme">
                  {CHOICES.map((c) => {
                    const active = opt.my_vote === c.status;
                    return (
                      <button
                        key={c.status}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onVote(poll.id, opt.id, c.status)}
                        className={cn(
                          'min-h-11 rounded-md border font-display text-xs font-bold uppercase tracking-[0.06em] transition-colors active:scale-[0.97]',
                          active ? c.active : 'border-border-strong bg-surface-elevated text-text-muted hover:text-text',
                        )}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </section>
  );
}
