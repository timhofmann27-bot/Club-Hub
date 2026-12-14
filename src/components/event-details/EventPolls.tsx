import { useState } from 'react';
import { Plus, BarChart2, X, Check, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sheet from '../ui/Sheet';
import EmptyState from '../ui/EmptyState';
import { Input } from '../ui/Field';

interface EventPollsProps {
  /** Current event id (used only for prop completeness, callers own fetching). */
  eventId: string;
  /** All polls for the event. */
  polls: any[];
  /** Reload the polls list from the server. */
  onLoadPolls: () => Promise<void> | void;
  /** Cast a vote for a given option. */
  onVote: (pollId: number, optionId: number) => Promise<void> | void;
  /** Revoke the current user's vote on a poll. */
  onUnvote: (pollId: number) => Promise<void> | void;
  /** Create a new poll with the given question and option texts. Returns success flag. */
  onCreate: (question: string, options: string[]) => Promise<boolean> | boolean;
}

/**
 * Umfragen-Tab der Aktionsverwaltung (Broadcast 2.0): Umfragen als Panels
 * mit Balken-Optionen (≥ 44 px), Abstimmende als Text, „Umfrage erstellen“
 * als Sheet. Der Elternteil liefert Daten und Server-Aktionen.
 */
export default function EventPolls({
  eventId: _eventId,
  polls,
  onLoadPolls,
  onVote,
  onUnvote,
  onCreate,
}: EventPollsProps) {
  const [showCreatePoll, setShowCreatePoll] = useState(false);
  const [pollForm, setPollForm] = useState<{ question: string; options: string[] }>({ question: '', options: ['', ''] });
  const [submittingPoll, setSubmittingPoll] = useState(false);

  const handleCreatePoll = async () => {
    if (!pollForm.question.trim()) {
      toast.error('Frage fehlt');
      return;
    }
    const validOptions = pollForm.options.filter(o => o.trim());
    if (validOptions.length < 2) {
      toast.error('Mindestens 2 Antwortoptionen');
      return;
    }

    setSubmittingPoll(true);
    try {
      const ok = await onCreate(pollForm.question.trim(), validOptions);
      if (ok) {
        toast.success('Umfrage erstellt');
        setShowCreatePoll(false);
        setPollForm({ question: '', options: ['', ''] });
        onLoadPolls();
      } else {
        toast.error('Fehler beim Erstellen');
      }
    } catch {
      toast.error('Verbindungsfehler');
    } finally {
      setSubmittingPoll(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold text-text">Umfragen</h2>
        <Button size="sm" icon={Plus} onClick={() => setShowCreatePoll(true)}>
          Umfrage
        </Button>
      </div>

      {polls.length === 0 ? (
        <EmptyState icon={BarChart2} title="Keine Umfragen" hint="Frag die Teilnehmer z. B. nach Essen, Treffpunkt oder Uhrzeit." />
      ) : (
        polls.map(poll => {
          const total = poll.options.reduce((s: number, o: any) => s + o.vote_count, 0);
          const myVoteId = poll.options.find((o: any) => o.i_voted)?.id;
          return (
            <Panel key={poll.id} label="Umfrage" action={<span className="text-xs tabular-nums text-text-dim">{total} {total === 1 ? 'Stimme' : 'Stimmen'}</span>}>
              <h3 className="font-display text-[1.0625rem] font-bold leading-snug text-text">{poll.question}</h3>
              <div className="mt-3 space-y-1.5">
                {poll.options.map((opt: any) => {
                  const pct = total > 0 ? Math.round((opt.vote_count / total) * 100) : 0;
                  const voted = opt.id === myVoteId;
                  const voterNames = opt.votes?.map((v: any) => v.name).join(', ');
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={voted}
                      onClick={() => (voted ? onUnvote(poll.id) : onVote(poll.id, opt.id))}
                      className={`relative min-h-11 w-full overflow-hidden rounded-md border text-left transition-colors ${
                        voted ? 'border-accent/60' : 'border-border hover:border-border-strong'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute inset-y-0 left-0 transition-all duration-700 ${voted ? 'bg-accent/15' : 'bg-surface-elevated'}`}
                        style={{ width: `${pct}%` }}
                      />
                      <span className="relative flex items-center justify-between gap-3 px-3 py-2.5">
                        <span className={`flex min-w-0 items-center gap-1.5 text-sm ${voted ? 'font-bold text-accent' : 'font-semibold text-text'}`}>
                          {voted && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                          <span className="truncate">{opt.option_text}</span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold tabular-nums text-text-dim">
                          {opt.vote_count} · {pct} %
                        </span>
                      </span>
                      {voterNames && opt.vote_count > 0 && (
                        <span className="relative block px-3 pb-2 text-xs leading-snug text-text-dim">{voterNames}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {myVoteId != null && (
                <Button variant="ghost" size="sm" icon={Undo2} className="-ml-2 mt-2" onClick={() => onUnvote(poll.id)}>
                  Stimme zurücknehmen
                </Button>
              )}
            </Panel>
          );
        })
      )}

      <Sheet
        isOpen={showCreatePoll}
        onClose={() => setShowCreatePoll(false)}
        desktopCenter
        lockClose={submittingPoll}
        title="Umfrage erstellen"
      >
        <div className="space-y-4 pb-1">
          <Input
            id="poll-question"
            label="Frage"
            value={pollForm.question}
            onChange={(e) => setPollForm(f => ({ ...f, question: e.target.value }))}
            placeholder="z. B. Was gibt es zum Abendessen?"
          />
          <div className="space-y-2">
            <p className="bc-label bc-label--plain">Antwortoptionen</p>
            {pollForm.options.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  aria-label={`Option ${i + 1}`}
                  value={opt}
                  onChange={(e) => {
                    const options = [...pollForm.options];
                    options[i] = e.target.value;
                    setPollForm(f => ({ ...f, options }));
                  }}
                  placeholder={`Option ${i + 1}`}
                  wrapperClassName="min-w-0 flex-1"
                />
                {pollForm.options.length > 2 && (
                  <IconButton
                    icon={X}
                    label={`Option ${i + 1} entfernen`}
                    variant="danger"
                    onClick={() => setPollForm(f => ({ ...f, options: f.options.filter((_, idx) => idx !== i) }))}
                  />
                )}
              </div>
            ))}
            {pollForm.options.length < 10 && (
              <Button
                variant="ghost"
                size="sm"
                icon={Plus}
                className="-ml-2"
                onClick={() => setPollForm(f => ({ ...f, options: [...f.options, ''] }))}
              >
                Option hinzufügen
              </Button>
            )}
          </div>
          <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
            <Button variant="secondary" onClick={() => setShowCreatePoll(false)} disabled={submittingPoll}>
              Abbrechen
            </Button>
            <Button icon={Check} loading={submittingPoll} onClick={handleCreatePoll}>
              Erstellen
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
