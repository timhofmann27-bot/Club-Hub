import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { Ban, Check, Gavel, Pencil, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Button from '../components/ui/Button';
import IconButton from '../components/ui/IconButton';
import Sticker from '../components/ui/Sticker';
import Sheet from '../components/ui/Sheet';
import Tabs from '../components/ui/Tabs';
import EmptyState from '../components/ui/EmptyState';
import Toggle from '../components/ui/Toggle';
import ActionMenu from '../components/ui/ActionMenu';
import ConfirmModal from '../components/ConfirmModal';
import MemberMultiSelect, { type SelectableMember } from '../components/MemberMultiSelect';
import { Input, Select, Textarea } from '../components/ui/Field';
import { PageSkeleton } from '../components/ui/Skeleton';
import { useIsAdmin } from '../contexts/AuthContext';
import { describePenalty, penaltyKind, penaltyStatusLabel, sumOpenMoney } from '../lib/penaltyCatalog.ts';
import { centsToInput, formatEuro, parseEuroInput } from '../lib/merchPricing';
import PenaltyDetail from '../components/PenaltyDetail';
import { cn } from '../lib/utils';
import type { Penalty, PenaltyCatalogEntry } from '../types';

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || 'Fehler');
  return data as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** SQLite-Zeitstempel (UTC, ohne Zone) → „7. Dez. 2026“ */
function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  try {
    const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
    return format(parseISO(iso), 'd. MMM yyyy', { locale: de });
  } catch {
    return '';
  }
}

interface FormState {
  title: string;
  description: string;
  kind: PenaltyFormKind;
  in_kind_penalty: string;
  /** Euro-Eingabe als Text („10,50“) */
  amount: string;
  is_active: boolean;
}

type PenaltyFormKind = 'in_kind' | 'money';

const EMPTY_FORM: FormState = { title: '', description: '', kind: 'in_kind', in_kind_penalty: '', amount: '', is_active: true };

/** Katalogeintrag → Formular (Sachstrafe oder Geldbetrag). */
function formFromEntry(entry: PenaltyCatalogEntry, isActive = entry.is_active === 1): FormState {
  const money = penaltyKind(entry) === 'money';
  return {
    title: entry.title,
    description: entry.description ?? '',
    kind: money ? 'money' : 'in_kind',
    in_kind_penalty: entry.in_kind_penalty ?? '',
    amount: money ? centsToInput(entry.amount_cents as number) : '',
    is_active: isActive,
  };
}

/** Euro-Feld: leer = ok (keine Strafe), sonst > 0 und gültig. */
function amountError(f: FormState): string | null {
  if (f.kind !== 'money' || f.amount.trim() === '') return null;
  const cents = parseEuroInput(f.amount);
  if (cents === null) return 'Bitte einen Betrag wie 10 oder 5,50 eingeben (max. 1.000 €)';
  if (cents === 0) return 'Betrag muss größer als 0 € sein';
  return null;
}

type MainTab = 'katalog' | 'strafen';
type PenaltyFilter = 'open' | 'done' | 'all';

export default function PenaltyCatalog() {
  const isAdmin = useIsAdmin();
  const [tab, setTab] = useState<MainTab>('katalog');
  const [entries, setEntries] = useState<PenaltyCatalogEntry[] | null>(null);
  const [editing, setEditing] = useState<PenaltyCatalogEntry | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<PenaltyCatalogEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [awarding, setAwarding] = useState<PenaltyCatalogEntry | null>(null);

  const load = useCallback(async () => {
    try {
      const url = isAdmin ? '/api/admin/penalty-catalog' : '/api/public/penalty-catalog';
      setEntries(await api<PenaltyCatalogEntry[]>(url));
    } catch (e: any) {
      toast.error(e?.message || 'Strafenkatalog konnte nicht geladen werden');
      setEntries([]);
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const openNew = () => {
    setForm(EMPTY_FORM);
    setEditing('new');
  };

  const openEdit = (entry: PenaltyCatalogEntry) => {
    setForm(formFromEntry(entry));
    setEditing(entry);
  };

  const closeForm = () => {
    if (!saving) setEditing(null);
  };

  const payloadFor = (f: FormState, entry?: PenaltyCatalogEntry) => ({
    title: f.title.trim(),
    description: f.description.trim() || null,
    // Nur die gewählte Art wird gespeichert, die andere geleert.
    in_kind_penalty: f.kind === 'in_kind' ? f.in_kind_penalty.trim() || null : null,
    amount_cents: f.kind === 'money' && f.amount.trim() ? parseEuroInput(f.amount) : null,
    is_active: f.is_active,
    sort_order: entry?.sort_order ?? 0,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      if (editing === 'new') {
        await api('/api/admin/penalty-catalog', jsonInit('POST', payloadFor(form)));
        toast.success('Eintrag angelegt');
      } else {
        await api(`/api/admin/penalty-catalog/${editing.id}`, jsonInit('PUT', payloadFor(form, editing)));
        toast.success('Eintrag gespeichert');
      }
      setEditing(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (entry: PenaltyCatalogEntry, active: boolean) => {
    const f = formFromEntry(entry, active);
    try {
      await api(`/api/admin/penalty-catalog/${entry.id}`, jsonInit('PUT', payloadFor(f, entry)));
      setEntries((prev) => prev?.map((x) => (x.id === entry.id ? { ...x, is_active: active ? 1 : 0 } : x)) ?? null);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api(`/api/admin/penalty-catalog/${toDelete.id}`, { method: 'DELETE' });
      toast.success('Eintrag gelöscht');
      setToDelete(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (entries === null) return <PageSkeleton />;

  const catalog = (
    <>
      {entries.length === 0 ? (
        <EmptyState
          icon={Gavel}
          title="Noch keine Einträge"
          hint={isAdmin ? 'Lege den ersten Verstoß mit seiner Strafe an – Sachstrafe oder Geldbetrag.' : 'Die Verwaltung hat noch keinen Strafenkatalog hinterlegt.'}
          action={
            isAdmin ? (
              <Button icon={Plus} onClick={openNew}>
                Eintrag anlegen
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {entries.map((entry) => {
            const inactive = entry.is_active !== 1;
            return (
              <li key={entry.id}>
                <Panel bar={inactive ? false : 'danger'} className={cn(inactive && 'opacity-60')}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-[1.0625rem] font-bold leading-snug text-text">{entry.title}</h2>
                        {inactive && <Sticker tone="neutral">Inaktiv</Sticker>}
                      </div>
                      {entry.description && (
                        <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-text-muted">{entry.description}</p>
                      )}
                      <PenaltyDetail entry={entry} className="mt-2" />
                    </div>
                    {isAdmin && (
                      <div className="flex shrink-0 items-center gap-1">
                        <IconButton icon={Pencil} label={`„${entry.title}“ bearbeiten`} onClick={() => openEdit(entry)} />
                        <IconButton icon={Trash2} label={`„${entry.title}“ löschen`} onClick={() => setToDelete(entry)} />
                      </div>
                    )}
                  </div>
                  {isAdmin && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <Toggle checked={!inactive} onChange={(v) => void toggleActive(entry, v)} label="Sichtbar" />
                      {!inactive && (
                        <Button variant="outline" size="sm" icon={UserPlus} onClick={() => setAwarding(entry)}>
                          Vergeben
                        </Button>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        eyebrow="Regeln"
        title="Strafenkatalog"
        subtitle={
          isAdmin
            ? 'Verstöße mit ihrer Strafe – Sachstrafe oder Geldbetrag. Über „Vergeben“ bekommt ein Mitglied die Strafe, unter „Strafen“ hakst du sie als erledigt bzw. bezahlt ab.'
            : 'Welche Verstöße es gibt – und welche Strafe dafür fällig wird.'
        }
        actions={
          isAdmin && tab === 'katalog' && entries.length > 0 ? (
            <Button icon={Plus} onClick={openNew}>
              Eintrag
            </Button>
          ) : undefined
        }
      />

      {isAdmin ? (
        <>
          <Tabs
            items={[
              { id: 'katalog', label: 'Katalog', icon: Gavel },
              { id: 'strafen', label: 'Strafen', icon: UserPlus },
            ]}
            value={tab}
            onChange={(id) => setTab(id as MainTab)}
            label="Strafenkatalog"
            idPrefix="strafen"
            fill
            swipeable
          />
          <div role="tabpanel" id={`strafen-panel-${tab}`} aria-labelledby={`strafen-tab-${tab}`} className="pt-4">
            {tab === 'katalog' ? catalog : <PenaltyList />}
          </div>
        </>
      ) : (
        catalog
      )}

      {isAdmin && (
        <Sheet
          isOpen={editing !== null}
          onClose={closeForm}
          lockClose={saving}
          desktopCenter
          title={editing === 'new' ? 'Neuer Eintrag' : 'Eintrag bearbeiten'}
        >
          <form onSubmit={save} className="space-y-4">
            <Input
              id="penalty-title"
              label="Verstoß"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="z. B. Unentschuldigt gefehlt"
              minLength={3}
              maxLength={80}
              required
            />
            <Textarea
              id="penalty-description"
              label="Beschreibung (optional)"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Wann gilt dieser Eintrag?"
              maxLength={500}
            />
            <div className="space-y-2">
              <span className="bc-label" id="penalty-kind-label">Art der Strafe</span>
              <Tabs
                variant="segmented"
                items={[
                  { id: 'in_kind', label: 'Sachstrafe' },
                  { id: 'money', label: 'Geldbetrag' },
                ]}
                value={form.kind}
                onChange={(id) => setForm({ ...form, kind: id as PenaltyFormKind })}
                label="Art der Strafe"
                idPrefix="penalty-kind"
                fill
              />
            </div>
            {form.kind === 'in_kind' ? (
              <Input
                id="penalty-in-kind"
                label="Sachstrafe (optional)"
                value={form.in_kind_penalty}
                onChange={(e) => setForm({ ...form, in_kind_penalty: e.target.value })}
                placeholder="z. B. Kuchen zum nächsten Treffen"
                maxLength={200}
              />
            ) : (
              <Input
                id="penalty-amount"
                label="Betrag in Euro"
                inputMode="decimal"
                autoComplete="off"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="z. B. 10 oder 5,50"
                maxLength={9}
                error={amountError(form) ?? undefined}
              />
            )}
            <Toggle
              checked={form.is_active}
              onChange={(v) => setForm({ ...form, is_active: v })}
              label="Sichtbar"
              description="Sichtbare Einträge sehen alle Mitglieder; nur sie lassen sich vergeben."
            />
            <div className="flex gap-2 pt-1">
              <Button variant="ghost" block onClick={closeForm} disabled={saving}>
                Abbrechen
              </Button>
              <Button type="submit" block loading={saving} disabled={form.title.trim().length < 3 || amountError(form) !== null}>
                Speichern
              </Button>
            </div>
          </form>
        </Sheet>
      )}

      {isAdmin && awarding && (
        <AwardSheet
          entry={awarding}
          onClose={() => setAwarding(null)}
          onDone={() => {
            setAwarding(null);
            setTab('strafen');
          }}
        />
      )}

      <ConfirmModal
        isOpen={toDelete !== null}
        title="Eintrag löschen?"
        message={`„${toDelete?.title ?? ''}“ wird aus dem Katalog entfernt. Bereits vergebene Strafen bleiben unverändert.`}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
        pending={deleting}
      />
    </div>
  );
}

/** Sheet „Strafe vergeben“: Mitglieder wählen, optional Aktion + Notiz. */
function AwardSheet({ entry, onClose, onDone }: { entry: PenaltyCatalogEntry; onClose: () => void; onDone: () => void }) {
  const [members, setMembers] = useState<SelectableMember[] | null>(null);
  const [events, setEvents] = useState<{ id: number; title: string }[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [eventId, setEventId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<SelectableMember[]>('/api/admin/persons').catch(() => []),
      api<{ id: number; title: string }[]>('/api/admin/events').catch(() => []),
    ]).then(([m, e]) => {
      if (!alive) return;
      setMembers(Array.isArray(m) ? m : []);
      setEvents(Array.isArray(e) ? e : []);
    });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSubmitting(true);
    try {
      const r = await api<{ created: number }>(
        '/api/admin/penalties',
        jsonInit('POST', {
          catalog_id: entry.id,
          person_ids: selectedIds,
          event_id: eventId ? Number(eventId) : null,
          note: note.trim() || null,
        }),
      );
      toast.success(r.created === 1 ? 'Strafe vergeben' : `${r.created} Strafen vergeben`);
      onDone();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet isOpen onClose={onClose} lockClose={submitting} desktopCenter title="Strafe vergeben">
      <form onSubmit={submit} className="space-y-4 pb-1">
        <Panel tone="danger" padding="sm">
          <p className="font-display font-bold text-text">{entry.title}</p>
          <PenaltyDetail entry={entry} className="mt-1" />
        </Panel>

        {members === null ? (
          <p className="text-sm text-text-dim">Mitglieder werden geladen …</p>
        ) : (
          <MemberMultiSelect members={members} selectedIds={selectedIds} onChange={setSelectedIds} />
        )}

        <Select id="award-event" label="Aktion (optional)" value={eventId} onChange={(e) => setEventId(e.target.value)}>
          <option value="">Keine Aktion</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.title}
            </option>
          ))}
        </Select>
        <Textarea
          id="award-note"
          label="Notiz (optional)"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="z. B. 30 Minuten zu spät"
          maxLength={300}
        />

        <div className="grid grid-cols-[1fr_2fr] gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Abbrechen
          </Button>
          <Button type="submit" variant="danger" icon={Gavel} loading={submitting} disabled={selectedIds.length === 0}>
            {selectedIds.length || 'Keine'} vergeben
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** Reiter „Strafen“: vergebene Strafen, offen → erledigt, aufheben. */
function PenaltyList() {
  const [filter, setFilter] = useState<PenaltyFilter>('open');
  const [rows, setRows] = useState<Penalty[] | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toRevoke, setToRevoke] = useState<Penalty | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api<Penalty[]>(`/api/admin/penalties?status=${filter}`));
    } catch (e: any) {
      toast.error(e?.message || 'Strafen konnten nicht geladen werden');
      setRows([]);
    }
  }, [filter]);

  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const setStatus = async (row: Penalty, status: Penalty['status']) => {
    setBusyId(row.id);
    try {
      await api(`/api/admin/penalties/${row.id}`, jsonInit('PATCH', { status }));
      const money = penaltyKind(row) === 'money';
      toast.success(status === 'done' ? (money ? 'Als bezahlt markiert' : 'Als erledigt markiert') : status === 'open' ? 'Wieder offen' : 'Strafe aufgehoben');
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <Tabs
        variant="segmented"
        items={[
          { id: 'open', label: 'Offen' },
          { id: 'done', label: 'Erledigt' },
          { id: 'all', label: 'Alle' },
        ]}
        value={filter}
        onChange={(id) => setFilter(id as PenaltyFilter)}
        label="Strafen filtern"
      />

      {rows && filter !== 'done' && (() => {
        const open = sumOpenMoney(rows);
        return open.count > 0 ? (
          <Panel tone="warning" padding="sm">
            <p className="text-sm text-text">
              <span className="bc-label bc-label--plain mr-1.5">Offen</span>
              <strong className="font-semibold tabular-nums">{formatEuro(open.cents)}</strong>
              <span className="text-text-muted"> · {open.count} Geldstrafe{open.count === 1 ? '' : 'n'}</span>
            </p>
          </Panel>
        ) : null;
      })()}

      {rows === null ? (
        <p className="text-sm text-text-dim">Wird geladen …</p>
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          icon={Check}
          title={filter === 'open' ? 'Keine offenen Strafen' : 'Keine Strafen'}
          hint="Strafen vergibst du im Reiter „Katalog“ über „Vergeben“."
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const revoked = row.status === 'revoked';
            return (
              <li key={row.id}>
                <Panel
                  bar={row.status === 'open' ? 'warning' : row.status === 'done' ? 'success' : false}
                  className={cn(revoked && 'opacity-60')}
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display text-[1.0625rem] font-bold leading-snug text-text">{row.person_name}</p>
                        <Sticker tone={row.status === 'open' ? 'warning' : row.status === 'done' ? 'success' : 'neutral'}>
                          {penaltyStatusLabel(row.status, row)}
                        </Sticker>
                      </div>
                      <p className={cn('mt-1 text-sm text-text', revoked && 'line-through')}>{describePenalty(row)}</p>
                      {row.note && <p className="mt-1 text-sm text-text-muted">{row.note}</p>}
                      <p className="mt-1 text-sm text-text-dim">
                        {formatDate(row.created_at)}
                        {row.event_title ? ` · ${row.event_title}` : ''}
                        {row.status === 'done' && row.resolved_at
                          ? ` · ${penaltyKind(row) === 'money' ? 'bezahlt' : 'erledigt'} ${formatDate(row.resolved_at)}`
                          : ''}
                      </p>
                    </div>
                    {!revoked && (
                      <ActionMenu
                        triggerLabel={`Weitere Aktionen für ${row.person_name}`}
                        items={[{ label: 'Aufheben', icon: Ban, danger: true, onClick: () => setToRevoke(row) }]}
                      />
                    )}
                  </div>
                  {!revoked && (
                    <div className="mt-3 border-t border-border pt-3">
                      {row.status === 'open' ? (
                        <Button
                          variant="success"
                          size="sm"
                          icon={Check}
                          loading={busyId === row.id}
                          onClick={() => void setStatus(row, 'done')}
                        >
                          {penaltyKind(row) === 'money' ? 'Bezahlt' : 'Erledigt'}
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={RotateCcw}
                          loading={busyId === row.id}
                          onClick={() => void setStatus(row, 'open')}
                        >
                          Wieder offen
                        </Button>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmModal
        isOpen={toRevoke !== null}
        title="Strafe aufheben?"
        message={`Die Strafe „${toRevoke?.title ?? ''}“ für ${toRevoke?.person_name ?? ''} wird aufgehoben und verschwindet aus dem Profil des Mitglieds.`}
        confirmLabel="Aufheben"
        onConfirm={() => {
          const row = toRevoke;
          setToRevoke(null);
          if (row) void setStatus(row, 'revoked');
        }}
        onCancel={() => setToRevoke(null)}
      />
    </div>
  );
}
