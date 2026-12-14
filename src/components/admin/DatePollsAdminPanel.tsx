import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import toast from 'react-hot-toast';
import { CalendarCheck, CalendarClock, Check, HelpCircle, Plus, Trash2, X, ArrowRight } from 'lucide-react';
import Panel from '../ui/Panel';
import Button, { ButtonLink } from '../ui/Button';
import IconButton from '../ui/IconButton';
import Sticker from '../ui/Sticker';
import Sheet from '../ui/Sheet';
import EmptyState from '../ui/EmptyState';
import { Input, Select, Textarea } from '../ui/Field';
import ConfirmModal from '../ConfirmModal';

type EventType = 'event' | 'wanderung' | 'sport' | 'demo' | 'spontan';

interface PollOption {
  id: number;
  proposed_date: string;
  location: string | null;
  meeting_point: string | null;
  type: EventType;
  yes_count: number;
  maybe_count: number;
  no_count: number;
  votes: { id: number; name: string; vote_status: 'yes' | 'maybe' | 'no' }[];
}

interface DatePoll {
  id: number;
  title: string;
  description: string | null;
  deadline: string | null;
  is_closed: number;
  final_event_id: number | null;
  created_at: string;
  options: PollOption[];
}

interface DraftOption { proposed_date: string; location: string; type: EventType }

const emptyOption = (): DraftOption => ({ proposed_date: '', location: '', type: 'event' });

const fmt = (iso: string, pattern: string) => {
  try { return format(parseISO(iso), pattern, { locale: de }); } catch { return iso; }
};

/**
 * Terminumfragen in der Orga-Übersicht: anlegen, Ergebnisse sehen, Termin
 * festlegen (legt die Aktion an und lädt alle mit Ja/Vielleicht ein) und
 * löschen. Mitglieder stimmen im Dashboard ab (DatePollsWidget).
 */
export default function DatePollsAdminPanel({ onEventCreated }: { onEventCreated?: () => void }) {
  const [polls, setPolls] = useState<DatePoll[] | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [options, setOptions] = useState<DraftOption[]>([emptyOption(), emptyOption()]);
  const [finalize, setFinalize] = useState<{ poll: DatePoll; option: PollOption } | null>(null);
  const [deleting, setDeleting] = useState<DatePoll | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/date-polls');
      if (res.ok) setPolls(await res.json());
      else setPolls([]);
    } catch {
      setPolls([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setDeadline('');
    setOptions([emptyOption(), emptyOption()]);
  };

  const filledOptions = options.filter((o) => o.proposed_date);
  const canSave = title.trim().length > 0 && filledOptions.length >= 2;

  const create = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/date-polls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          deadline: deadline || null,
          options: filledOptions.map((o) => ({ proposed_date: o.proposed_date, location: o.location.trim() || null, type: o.type })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success('Terminumfrage gestartet – alle Mitglieder wurden benachrichtigt');
      setCreating(false);
      resetForm();
      load();
    } catch (e: any) {
      toast.error(e?.message || 'Umfrage konnte nicht angelegt werden');
    } finally {
      setSaving(false);
    }
  };

  const doFinalize = async () => {
    if (!finalize) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/date-polls/${finalize.poll.id}/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optionId: finalize.option.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success('Termin festgelegt – Aktion angelegt');
      setFinalize(null);
      load();
      onEventCreated?.();
    } catch (e: any) {
      toast.error(e?.message || 'Termin konnte nicht festgelegt werden');
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/date-polls/${deleting.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      toast.success('Terminumfrage gelöscht');
      setDeleting(null);
      load();
    } catch {
      toast.error('Löschen fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  };

  const open = (polls ?? []).filter((p) => !p.is_closed);
  const closed = (polls ?? []).filter((p) => p.is_closed);

  return (
    <>
      <Panel
        label="Terminumfragen"
        action={<Button size="sm" variant="ghost" icon={Plus} aria-label="Neue Terminumfrage" onClick={() => setCreating(true)}>Neu</Button>}
      >
        {polls === null ? (
          <p className="text-sm text-text-dim">Lädt …</p>
        ) : open.length === 0 ? (
          <EmptyState
            compact
            icon={CalendarClock}
            title="Keine offene Umfrage"
            hint="Schlag mehrere Termine vor – die Mitglieder stimmen im Dashboard ab, du legst danach den besten fest."
          />
        ) : (
          <ul className="divide-y divide-border">
            {open.map((poll) => {
              const best = Math.max(0, ...poll.options.map((o) => o.yes_count));
              const voters = new Set(poll.options.flatMap((o) => o.votes.map((v) => v.id))).size;
              return (
                <li key={poll.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-[1.0625rem] font-bold text-text">{poll.title}</h3>
                      <p className="mt-0.5 text-sm text-text-dim">
                        {voters} {voters === 1 ? 'Person hat' : 'Personen haben'} abgestimmt
                        {poll.deadline && <> · bis {fmt(poll.deadline, 'EE dd.MM., HH:mm')}</>}
                      </p>
                    </div>
                    <IconButton icon={Trash2} label={`Umfrage „${poll.title}“ löschen`} variant="ghost" onClick={() => setDeleting(poll)} />
                  </div>
                  <ol className="mt-3 divide-y divide-border border-t border-border">
                    {poll.options.map((opt) => {
                      const leading = best > 0 && opt.yes_count === best;
                      return (
                        <li key={opt.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
                              {fmt(opt.proposed_date, 'EEEE, dd.MM. · HH:mm')}
                              {leading && <Sticker tone="accent">Vorn</Sticker>}
                            </p>
                            {opt.location && <p className="truncate text-sm text-text-dim">{opt.location}</p>}
                            <p className="mt-1 flex flex-wrap gap-x-3 text-xs font-semibold tabular-nums">
                              <span className="inline-flex items-center gap-1 text-success"><Check className="h-3.5 w-3.5" aria-hidden="true" />{opt.yes_count} Ja</span>
                              <span className="inline-flex items-center gap-1 text-warning"><HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />{opt.maybe_count} Vielleicht</span>
                              <span className="inline-flex items-center gap-1 text-danger"><X className="h-3.5 w-3.5" aria-hidden="true" />{opt.no_count} Nein</span>
                            </p>
                          </div>
                          <Button size="sm" variant={leading ? 'primary' : 'secondary'} icon={CalendarCheck} onClick={() => setFinalize({ poll, option: opt })}>
                            Festlegen
                          </Button>
                        </li>
                      );
                    })}
                  </ol>
                </li>
              );
            })}
          </ul>
        )}

        {closed.length > 0 && (
          <div className="mt-4 border-t border-border pt-2">
            <button
              type="button"
              onClick={() => setShowClosed(!showClosed)}
              aria-expanded={showClosed}
              className="flex min-h-11 w-full items-center justify-between text-xs font-bold uppercase tracking-[0.08em] text-text-muted hover:text-text"
            >
              <span>Abgeschlossen · {closed.length}</span>
              <ArrowRight className={`h-4 w-4 transition-transform ${showClosed ? 'rotate-90' : ''}`} aria-hidden="true" />
            </button>
            {showClosed && (
              <ul className="divide-y divide-border">
                {closed.map((poll) => (
                  <li key={poll.id} className="flex min-h-12 items-center gap-2 py-1">
                    <span className="min-w-0 flex-1 truncate text-sm text-text-muted">{poll.title}</span>
                    {poll.final_event_id ? (
                      <ButtonLink to={`/events/${poll.final_event_id}`} size="sm" variant="ghost" iconRight={ArrowRight}>Aktion</ButtonLink>
                    ) : (
                      <Sticker>Geschlossen</Sticker>
                    )}
                    <IconButton icon={Trash2} label={`Umfrage „${poll.title}“ löschen`} variant="ghost" onClick={() => setDeleting(poll)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Panel>

      <Sheet isOpen={creating} onClose={() => setCreating(false)} title="Neue Terminumfrage" desktopCenter lockClose={saving}>
        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); create(); }}
        >
          <Input id="poll-title" label="Titel" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Sommerfest" />
          <Textarea id="poll-desc" label="Beschreibung (optional)" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          <Input
            id="poll-deadline"
            label="Abstimmen bis (optional)"
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="[color-scheme:dark]"
          />

          <fieldset className="space-y-3">
            <legend className="bc-label mb-2">Terminvorschläge (mind. 2)</legend>
            {options.map((opt, i) => (
              <div key={i} className="space-y-3 border-t border-border pt-3 first-of-type:border-t-0 first-of-type:pt-0">
                <div className="flex items-end gap-2">
                  <Input
                    id={`poll-opt-${i}-date`}
                    label={`Termin ${i + 1}`}
                    type="datetime-local"
                    required={i < 2}
                    value={opt.proposed_date}
                    onChange={(e) => setOptions((all) => all.map((o, j) => (j === i ? { ...o, proposed_date: e.target.value } : o)))}
                    className="[color-scheme:dark]"
                    wrapperClassName="flex-1"
                  />
                  {options.length > 2 && (
                    <IconButton
                      icon={X}
                      label={`Termin ${i + 1} entfernen`}
                      variant="ghost"
                      onClick={() => setOptions((all) => all.filter((_, j) => j !== i))}
                    />
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                  <Input
                    id={`poll-opt-${i}-loc`}
                    label="Ort (optional)"
                    value={opt.location}
                    onChange={(e) => setOptions((all) => all.map((o, j) => (j === i ? { ...o, location: e.target.value } : o)))}
                  />
                  <Select
                    id={`poll-opt-${i}-type`}
                    label="Typ"
                    value={opt.type}
                    onChange={(e) => setOptions((all) => all.map((o, j) => (j === i ? { ...o, type: e.target.value as EventType } : o)))}
                  >
                    <option value="event">Aktion</option>
                    <option value="wanderung">Wanderung</option>
                    <option value="sport">Sport</option>
                    <option value="demo">Demo</option>
                    <option value="spontan">Spontan</option>
                  </Select>
                </div>
              </div>
            ))}
            {options.length < 10 && (
              <Button type="button" variant="secondary" size="sm" icon={Plus} onClick={() => setOptions((all) => [...all, emptyOption()])}>
                Weiteren Termin
              </Button>
            )}
          </fieldset>

          <Button type="submit" block size="lg" loading={saving} disabled={!canSave}>
            Umfrage starten
          </Button>
        </form>
      </Sheet>

      <ConfirmModal
        isOpen={!!finalize}
        title="Termin festlegen?"
        message={finalize
          ? `„${finalize.poll.title}“ wird für ${fmt(finalize.option.proposed_date, 'EEEE, dd.MM. HH:mm')} Uhr angelegt. Alle mit Ja (${finalize.option.yes_count}) oder Vielleicht (${finalize.option.maybe_count}) werden eingeladen, die Umfrage wird geschlossen.`
          : ''}
        confirmLabel="Festlegen"
        tone="accent"
        pending={busy}
        onConfirm={doFinalize}
        onCancel={() => setFinalize(null)}
      />
      <ConfirmModal
        isOpen={!!deleting}
        title="Umfrage löschen?"
        message={deleting ? `„${deleting.title}“ und alle Stimmen werden gelöscht. Eine bereits angelegte Aktion bleibt bestehen.` : ''}
        pending={busy}
        onConfirm={doDelete}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}
